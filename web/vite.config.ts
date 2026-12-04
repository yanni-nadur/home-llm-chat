// -- IMPORTS

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// -- STATEMENTS

export default defineConfig({
    plugins: [react()],
    server: {
        host: "0.0.0.0",
        port: 5173,
        proxy: {
            "/api": {
                target: "http://127.0.0.1:8787",
                changeOrigin: true
            }
        }
    }
});
