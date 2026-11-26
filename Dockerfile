FROM python:3.12-slim
WORKDIR /app
COPY standalone/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY standalone /app/standalone
ENV CLOUDLOOM_DB=/data/cloudloom.db
EXPOSE 8080
CMD ["uvicorn","standalone.server:app","--host","0.0.0.0","--port","8080"]
