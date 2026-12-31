# Financi — Guia do Sistema (GitHub Pages + Firebase)

Seu sistema financeiro pessoal está publicado 24h no **GitHub Pages** e conectado ao **Firebase (Google — plano gratuito Spark)** com sincronização em tempo real entre PC e celular e **sem pausa por inatividade**.

## Links
- **Aplicativo online (PC e Celular):** https://aestetic-perfection.github.io/financi/
- **Repositório no GitHub:** https://github.com/Aestetic-Perfection/financi
- **Painel Firebase:** https://console.firebase.google.com/project/financi-pessoal-2027/overview

## Como usar no PC e no Celular
1. Abra **https://aestetic-perfection.github.io/financi/**.
2. Clique em **Entrar / Criar Conta**, digite seu e-mail e uma senha (mín. 6 caracteres) e clique em **Criar Conta**.
3. No celular, abra o mesmo link, faça login com o **mesmo e-mail e senha** e instale na tela inicial:
   - **Android (Chrome):** menu `⋮` → **Adicionar à tela inicial** / **Instalar aplicativo**.
   - **iPhone (Safari):** botão **Compartilhar** → **Adicionar à Tela de Início**.

## Segurança e Backup
- O banco **Cloud Firestore** (`southamerica-east1`, São Paulo) está protegido por regras em `firestore.rules` que garantem isolamento total por usuário (`request.auth.uid == userId`).
- Você também pode baixar um **Backup JSON** a qualquer momento clicando no indicador de nuvem no topo do aplicativo.
