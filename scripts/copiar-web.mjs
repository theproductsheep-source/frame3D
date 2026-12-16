// Copia os arquivos estáticos de web/ para dist/ (o JavaScript compilado já sai em dist/js).
import { cpSync, mkdirSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
cpSync('web', 'dist', { recursive: true });
console.log('web/ copiado para dist/');
