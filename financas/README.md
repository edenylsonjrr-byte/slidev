# Minhas finanças

Painel de controle financeiro pessoal, sem etapa de build. As regras de conta ficam em `motor.js` (funções puras), a tela em `app.js` e a gravação em `dados.js`.

- Aberto pelo Claude: dados no banco do artefato, iguais no iPhone e no PC, com assistente de IA.
- Hospedado como site (HTTPS): dá para instalar pela tela de início e usar sem internet. Os dados ficam só no aparelho e não há assistente.

Testes das regras:

```bash
node --test financas/motor.test.js
```
