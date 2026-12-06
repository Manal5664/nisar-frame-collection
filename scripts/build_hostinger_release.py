from __future__ import annotations

import argparse
import hashlib
import json
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


ROOT = Path(__file__).resolve().parents[1]
TEMPLATE_ARCHIVE = ROOT / "deploy" / "hostinger-nisar-frame-final-same-origin-20261206.zip"
REQUIRED_ADDITIONS = [
    ".node-version",
    "frontend/src/catalog-taxonomy.js",
    "server.js",
    "server/scripts/diagnose-product-catalog.js",
    "deploy/hostinger-www-to-apex.htaccess.rules.txt",
]
REQUIRED_RUNTIME_FILES = [
    "package.json",
    "package-lock.json",
    "server.js",
    "server/src/index.js",
]
FORBIDDEN_PARTS = {
    ".env",
    ".env.local",
    "node_modules",
    ".data",
    "media",
    "backups",
    ".venv",
    ".git",
    ".cache",
    ".npm",
    "runtime_cache",
    "__pycache__",
    ".pytest_cache",
}


def main() -> None:
    parser = argparse.ArgumentParser(description="Build a clean Hostinger Node.js deployment archive.")
    parser.add_argument(
        "output",
        nargs="?",
        default="deploy/nisar-frame-hostinger-final-verified.zip",
        help="New archive path (final output in deploy/, or a temporary candidate in the OS temp directory).",
    )
    args = parser.parse_args()
    requested_output = Path(args.output)
    output = (requested_output if requested_output.is_absolute() else ROOT / requested_output).resolve()
    allowed_output_roots = [(ROOT / "deploy").resolve(), Path(tempfile.gettempdir()).resolve()]
    if not any(output.is_relative_to(allowed_root) for allowed_root in allowed_output_roots):
        raise SystemExit("Output must be inside deploy/ or the operating system temporary directory.")
    if output.exists():
        raise SystemExit(f"Refusing to overwrite existing release archive: {output}")

    with ZipFile(TEMPLATE_ARCHIVE) as template:
        # Keep the audited application file set from the known release, while
        # taking the compiled asset filenames from the fresh production build.
        # Vite content-hashes these names, so retaining the template names can
        # leave index.html pointing at an asset that no longer exists.
        files = {
            relative for relative in template.namelist()
            if not relative.startswith("dist/assets/")
        }
    files.update(
        relative.relative_to(ROOT).as_posix()
        for relative in (ROOT / "dist" / "assets").glob("*")
        if relative.is_file()
    )
    files.update(REQUIRED_ADDITIONS)
    files.update(
        path.relative_to(ROOT).as_posix()
        for path in (ROOT / "server" / "src").rglob("*.js")
        if path.is_file()
    )
    files.update(REQUIRED_RUNTIME_FILES)
    files = sorted(files)

    missing = [relative for relative in files if not (ROOT / relative).is_file()]
    if missing:
        raise SystemExit("Release files are missing: " + ", ".join(missing))

    forbidden = [
        relative
        for relative in files
        if any(part.lower() in FORBIDDEN_PARTS for part in Path(relative).parts)
        or Path(relative).name.lower() in FORBIDDEN_PARTS
        or Path(relative).suffix.lower() == ".zip"
    ]
    if forbidden:
        raise SystemExit("Refusing to package sensitive or persistent data: " + ", ".join(forbidden))

    missing_required = sorted(set(REQUIRED_RUNTIME_FILES) - set(files))
    if missing_required:
        raise SystemExit("Required Hostinger root/runtime files are missing: " + ", ".join(missing_required))

    package_info = json.loads((ROOT / "package.json").read_text(encoding="utf8"))
    lock_info = json.loads((ROOT / "package-lock.json").read_text(encoding="utf8"))
    lock_root = lock_info.get("packages", {}).get("", {})
    if lock_root.get("dependencies") != package_info.get("dependencies"):
        raise SystemExit("package-lock.json root runtime dependencies do not match package.json.")
    built_at = datetime.now(timezone.utc).replace(microsecond=0)
    release_id = f"nisars-frame-{package_info['version']}-{built_at.strftime('%Y%m%dT%H%M%SZ')}"
    manifest = {
        "release_id": release_id,
        "application": "Nisar's Frame Collection",
        "version": package_info["version"],
        "built_at_utc": built_at.isoformat().replace("+00:00", "Z"),
        "entrypoint": package_info["scripts"]["start"],
        "hostinger_entry_file": "server.js",
        "node_engine": package_info.get("engines", {}).get("node"),
        "runtime_dependencies": package_info.get("dependencies", {}),
        "frontend_assets": [relative for relative in files if relative.startswith("dist/assets/")],
        "files": {
            relative: hashlib.sha256((ROOT / relative).read_bytes()).hexdigest()
            for relative in files
        },
        "preserves_production_database": True,
        "requires_hostinger_public_html_redirect": "deploy/hostinger-www-to-apex.htaccess.rules.txt",
    }

    output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(output, "x", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for relative in files:
            archive.write(ROOT / relative, relative)
        archive.writestr("release-manifest.json", json.dumps(manifest, indent=2) + "\n")

    with ZipFile(output) as archive:
        bad_file = archive.testzip()
        archive_names = set(archive.namelist())
        packaged_manifest = json.loads(archive.read("release-manifest.json"))
        absent_root_files = sorted(set(REQUIRED_RUNTIME_FILES) - archive_names)
        if bad_file or packaged_manifest["release_id"] != release_id:
            output.unlink(missing_ok=True)
            raise SystemExit(f"Release verification failed at {bad_file or 'release-manifest.json'}.")
        if absent_root_files:
            output.unlink(missing_ok=True)
            raise SystemExit("Hostinger root/runtime files are missing from the ZIP: " + ", ".join(absent_root_files))
        for relative, expected_hash in manifest["files"].items():
            if hashlib.sha256(archive.read(relative)).hexdigest() != expected_hash:
                output.unlink(missing_ok=True)
                raise SystemExit(f"Release checksum verification failed: {relative}")

    archive_hash = hashlib.sha256(output.read_bytes()).hexdigest()
    try:
        display_output = output.relative_to(ROOT)
    except ValueError:
        display_output = output
    print(f"Created {display_output} with {len(files) + 1} files.")
    print(f"Release ID: {release_id}")
    print(f"SHA-256: {archive_hash}")


if __name__ == "__main__":
    main()
