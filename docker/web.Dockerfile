# Serves the built static files only. No DB, no Node, runs as non-root on port 8080.
FROM nginxinc/nginx-unprivileged:1.29-alpine

COPY docker/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY docker/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf

EXPOSE 8080
