FROM python:3.12-slim
WORKDIR /app
COPY services/worker/pyproject.toml ./pyproject.toml
COPY services/worker/src ./src
RUN pip install --no-cache-dir . && useradd --system --uid 10001 worker
USER 10001
CMD ["python", "-m", "aifix_worker"]
