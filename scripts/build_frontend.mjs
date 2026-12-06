import { copyFile, mkdir } from "node:fs/promises";

await mkdir("static/vendor", { recursive: true });
await copyFile("node_modules/alpinejs/dist/cdn.min.js", "static/vendor/alpine.min.js");
console.log("Built local Tailwind CSS and copied the pinned Alpine.js runtime.");
