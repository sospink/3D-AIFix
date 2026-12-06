FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
WORKDIR /app
COPY services/worker/requirements.lock.txt ./requirements.lock.txt
RUN pip install --no-cache-dir --require-hashes -r requirements.lock.txt
COPY services/worker/pyproject.toml ./pyproject.toml
COPY services/worker/src ./src
RUN pip install --no-cache-dir --no-deps . && useradd --system --uid 10001 worker
USER 10001
CMD ["python", "-m", "aifix_worker"]
