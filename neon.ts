import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: false,
  buckets: {
    // Public read so image URLs work directly in posts; writes still require branch credentials.
    media: { access: "public_read" },
    // Private so paid product files can only be fetched by the CMS function after payment.
    files: { access: "private" },
  },
  functions: {
    cms: {
      name: "CMS API",
      source: "./server/neon/cms.ts",
      env: {
        JWT_SECRET: { value: process.env.JWT_SECRET, required: true },
        CORS_ORIGIN: { value: process.env.CORS_ORIGIN, required: false },
      },
    },
    media: {
      name: "Media processor",
      source: "./server/neon/media.ts",
      // sharp ships a native linux-arm64 addon; let Neon stage it beside the bundle.
      externalPackages: ["sharp"],
    },
  },
  triggers: {
    "media-on-upload": {
      type: "storage_object_created",
      function: "media",
      bucket: "media",
      prefix: "originals/",
      functionPath: "/process",
    },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
