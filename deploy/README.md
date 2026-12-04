# 部署模板

本次以宿主机运行Web/API/Worker、复用本机MySQL与Docker MinIO为实际验证环境。

Compose提供未来容器化模板，复用宿主机已有中间件，不创建MySQL/MinIO，也不修改其他容器。运行前需为容器来源网段配置独立、受限数据库账号，不能直接依赖localhost-only本机开发账号。先更新私有配置，再执行构建。

```sh
docker compose -f deploy/compose.yml config --quiet
# 确认专用账号、端口和镜像后再执行：
docker compose -f deploy/compose.yml up --build
```

Web容器入口3001，API8080；不要与本机API同时占用8080。对象存储签名地址若用于浏览器，后续需单独配置浏览器可达endpoint；不能把host.docker.internal交给外部云API。

生产镜像在交付时锁定摘要；TLS在入口终止，启用Secure Cookie，私密变量由部署环境注入，不打入镜像。
