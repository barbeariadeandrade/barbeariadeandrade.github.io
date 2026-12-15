# Barbearia De Andrade

Aplicação web React + Vite para apresentação da barbearia, catálogo e agendamento online integrado ao Supabase.

## Estrutura incluída
- Página inicial responsiva e catálogo com os 11 serviços e valores informados.
- Cadastro e login por Supabase Auth.
- Fluxo de agendamento com seleção de serviços, barbeiro, data e horários disponíveis.
- Área do cliente com consulta e cancelamento de seus agendamentos.
- Base inicial de painel administrativo.
- Schema PostgreSQL com perfis, serviços, barbeiros, expediente, bloqueios e agendamentos.
- Proteção contra sobreposição de reservas no banco de dados.

## Configuração necessária
1. Crie um projeto no Supabase.
2. Execute todo o arquivo `supabase/schema.sql` no SQL Editor.
3. Copie `.env.example` para `.env` e configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
4. Crie uma conta pelo site e promova-a a administradora usando o SQL comentado no final do schema.
5. Cadastre barbeiro(s) em `barbers` e horários em `working_hours`.
6. Configure endereço, telefone, fotos oficiais e horários reais da barbearia antes de publicar.

## Desenvolvimento
```bash
npm install
npm run dev
```

## Publicação
```bash
npm run build
```
Publique a pasta `dist` em uma hospedagem compatível com Vite e configure as variáveis de ambiente no painel da hospedagem.

## Integrações ainda não ativadas
Google Calendar, notificações de e-mail/WhatsApp, recuperação de senha personalizada e telas completas de edição administrativa ainda dependem de configuração e desenvolvimento adicional em ambiente seguro de servidor. Não coloque a chave `service_role` nem segredos OAuth no navegador. O Supabase é a fonte principal dos agendamentos.

Luzes e Platinado iniciam com preço zero e não podem ser reservados até que o administrador configure um preço ou autorize explicitamente o atendimento gratuito.
