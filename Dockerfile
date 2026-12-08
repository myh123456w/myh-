FROM python:3.12-slim
WORKDIR /app
COPY . .
ENV ORDER_HOST=0.0.0.0 PORT=8848
EXPOSE 8848
CMD ["python", "server.py"]
