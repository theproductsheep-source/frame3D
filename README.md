# Frame 3D

CAD para construção em Steel Frame (LSF): desenhe paredes e o programa gera a estrutura (montantes, guias, vigas) conforme o manual de perfis e as normas ABNT.

**Fase atual: F0** — editor 2D com Parede e Linha, medidas digitadas, salvar/abrir (`.frame3d`).
Pré-dimensionamento — não substitui projeto estrutural nem ART. Valores marcados (*) são provisórios.

## Usar
`npm install && npm run build && npm run serve` → http://localhost:5173

Atalhos: **W** parede · **L** linha · **V** selecionar · **Enter** finaliza · **Esc** cancela · **Shift** ângulo livre · **Espaço/botão do meio** arrasta · roda do mouse = zoom · **F** enquadra · **Ctrl+Z/Y** desfaz/refaz · **Ctrl+S** salva.
Durante o desenho, digite a medida (`4000`, `4,5m`, `250cm`) e Enter.

## Testes
`npm test`
