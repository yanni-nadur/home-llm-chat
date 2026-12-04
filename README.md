# Home LLM Chat

Chat local para PC e celular na Wi‑Fi de casa, usando o modelo carregado no LM Studio.
Você pode enviar arquivos de exemplo; o servidor resume o estilo de escrita e injeta isso no system prompt.

## Pré-requisitos

1. LM Studio instalado, com o modelo carregado (ex.: Gemma)
2. Node.js 20+
3. PC e celular na mesma rede Wi‑Fi

## Rodar (tudo de uma vez)

Na pasta do projeto:

```powershell
.\start.cmd
```

Ou:

```powershell
npm start
```

O script:

1. Instala dependências se `node_modules` estiver ausente
2. Garante que o Bionic/LM Studio responde à CLI `lms` (reinicia o app se estiver travado)
3. Sobe o servidor local (`lms server start --port 1234`)
4. Carrega o modelo
5. Inicia API + interface
6. Mostra as URLs do PC e do celular

Se o Bionic estiver travado com “Acesso negado”, o script pede elevação (UAC) para reiniciar. Se ainda falhar, feche pelo tray/Gerenciador de Tarefas e rode `npm start` de novo.

- No PC: http://localhost:5173
- No celular: o script imprime `http://SEU_IP:5173`

Ctrl+C encerra API e web.

Opções úteis:

```powershell
.\start.ps1 -SkipLmStudio
.\start.ps1 -ForceInstall
.\start.ps1 -Model "outro-modelo"
```

Na UI do LM Studio, permita acesso na rede local se a opção existir.

## Uso

1. Confirme o status **LM Studio online** no topo
2. Em **Estilo**, envie um `.txt`, `.md`, `.json`, `.docx` ou `.pdf` de exemplo
3. Espere o guia de estilo ser gerado
4. Converse — as próximas respostas tentam imitar esse estilo

## Variáveis (opcional)

No servidor:

- `LM_STUDIO_URL` (padrão `http://127.0.0.1:1234`)
- `LM_STUDIO_MODEL` (padrão `gemma4-26b-a4b-uncensored-hauhaucs-balanced`)
- `PORT` (padrão `8787`)
- `HOST` (padrão `0.0.0.0`)

## Notas

- O contexto local é curto; por isso o arquivo vira um **resumo de estilo**, não o texto inteiro.
- Firewall do Windows pode pedir permissão na primeira vez — aceite para rede privada.
- Este projeto é separado do `espaco-yoga-somos-um`.
