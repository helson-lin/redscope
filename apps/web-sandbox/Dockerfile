FROM python:3.12-alpine
RUN apk add --no-cache curl ca-certificates && adduser -D -u 10001 sandbox
WORKDIR /app
COPY apps/web-sandbox/server.py ./server.py
USER sandbox
EXPOSE 8788
CMD ["python", "-B", "server.py"]
