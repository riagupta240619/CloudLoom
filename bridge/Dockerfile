FROM python:3.11-slim
WORKDIR /app
COPY vendors/cloudguardian/backend/requirements.txt /tmp/cloudguardian-requirements.txt
RUN pip install --no-cache-dir -r /tmp/cloudguardian-requirements.txt
COPY vendors/cloudguardian/backend /app/backend
COPY bridge /app/bridge
ENV PYTHONPATH=/app/backend
EXPOSE 8001
CMD ["uvicorn", "bridge.guardian:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "1"]
