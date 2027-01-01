import {defineConfig} from '@playwright/test';
export default defineConfig({workers:1,timeout:120000,use:{actionTimeout:30000,launchOptions:{timeout:120000}}});
