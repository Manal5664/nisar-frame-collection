#!/usr/bin/env bash
set -euo pipefail
script_dir="$(cd "$(dirname "$0")" && pwd)"
project_root="$(cd "$script_dir/.." && pwd)"
env_file="${ENV_FILE:-$project_root/.env}"
if [[ -f "$env_file" ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
        [[ "$line" == *=* ]] || continue
        key="${line%%=*}"
        value="${line#*=}"
        case "$key" in
            DB_NAME|DB_USER|DB_PASSWORD|DB_HOST|DB_PORT|BACKUP_DIRECTORY|BACKUP_RETENTION_DAYS)
                value="${value%$'\r'}"
                if [[ "$value" == \"*\" ]]; then value="${value#\"}"; value="${value%\"}"; fi
                if [[ "$value" == \'*\' ]]; then value="${value#\'}"; value="${value%\'}"; fi
                printf -v "$key" '%s' "$value"
                export "$key"
                ;;
        esac
    done < "$env_file"
fi
: "${DB_NAME:?Set DB_NAME}"
: "${DB_USER:?Set DB_USER}"
: "${DB_PASSWORD:?Set DB_PASSWORD}"
backup_dir="${BACKUP_DIRECTORY:-$project_root/backups}"
[[ "$backup_dir" = /* ]] || backup_dir="$project_root/$backup_dir"
backup_dir="$backup_dir/automated"
umask 077
mkdir -p "$backup_dir"
stamp="$(date -u +%Y%m%d-%H%M%S)"
dump_file="$backup_dir/db-$DB_NAME-$stamp.dump"
media_file="$backup_dir/media-$stamp.tar.gz"
pgpass_file="$(mktemp)"
trap 'rm -f "$pgpass_file"; unset DB_PASSWORD' EXIT
escape_pgpass() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/:/\\:/g'; }
printf '%s:%s:%s:%s:%s\n' "$(escape_pgpass "${DB_HOST:-127.0.0.1}")" "${DB_PORT:-5432}" "$(escape_pgpass "$DB_NAME")" "$(escape_pgpass "$DB_USER")" "$(escape_pgpass "$DB_PASSWORD")" > "$pgpass_file"
chmod 600 "$pgpass_file"
export PGPASSFILE="$pgpass_file"
pg_dump --host="${DB_HOST:-127.0.0.1}" --port="${DB_PORT:-5432}" --username="$DB_USER" --dbname="$DB_NAME" --format=custom --no-password --file="$dump_file"
if [[ -d "$project_root/media" ]]; then tar -czf "$media_file" -C "$project_root" media; fi
retention="${BACKUP_RETENTION_DAYS:-30}"
find "$backup_dir" -maxdepth 1 -type f \( -name 'db-*.dump' -o -name 'media-*.tar.gz' \) -mtime "+$retention" -delete
printf 'Database archive created: %s\n' "$dump_file"
[[ ! -f "$media_file" ]] || printf 'Media archive created: %s\n' "$media_file"
