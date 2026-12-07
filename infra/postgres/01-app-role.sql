-- O app conecta como "nexo", dono do banco mas NÃO superusuário: superusuário ignora RLS.
CREATE ROLE nexo LOGIN PASSWORD 'nexo' NOSUPERUSER CREATEDB;
CREATE DATABASE nexo OWNER nexo;
