import { themeScript } from '../src/theme.js';
import { writeFile } from 'node:fs/promises';
await writeFile(new URL('../docs/assets/theme.js', import.meta.url), themeScript + String.fromCharCode(10));
