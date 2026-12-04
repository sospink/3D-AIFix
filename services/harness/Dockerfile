FROM python:3.12-slim
WORKDIR /app
COPY services/harness/pyproject.toml ./pyproject.toml
COPY services/harness/src ./src
RUN pip install --no-cache-dir . && useradd --system --uid 10002 planner
USER 10002
ENV HOME=/tmp
CMD ["python", "-m", "aifix_harness"]
