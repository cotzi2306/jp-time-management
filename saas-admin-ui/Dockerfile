# Etapa 1: Construcción (Build)
FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# En producción, esto genera la carpeta /dist
RUN npm run build 

# Etapa 2: Servidor Web (Nginx)
FROM nginx:alpine
# Copiamos los archivos compilados al servidor Nginx
COPY --from=builder /app/dist /usr/share/nginx/html
# Copiamos una configuración personalizada para manejar el enrutamiento de la SPA
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]