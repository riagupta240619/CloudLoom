# Stage 1: Build Frontend
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

# Stage 2: Python Backend
FROM python:3.12-slim
WORKDIR /app
COPY standalone/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY standalone /app/standalone
COPY --from=frontend-builder /app/frontend/dist /app/standalone/dist
ENV CLOUDLOOM_DB=/data/cloudloom.db
EXPOSE 8080
CMD ["uvicorn","standalone.server:app","--host","0.0.0.0","--port","8080"]
