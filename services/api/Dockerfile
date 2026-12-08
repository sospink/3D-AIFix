FROM maven:3.9.12-eclipse-temurin-21@sha256:c3c9d3ac4ce8431a3995c0318b8d390f448e693dd4fabc16e9b68d2e1f3d7b46 AS build
WORKDIR /source
COPY services/api/pom.xml ./pom.xml
RUN mvn -q dependency:go-offline
COPY services/api/src ./src
RUN mvn -q -DskipTests package
FROM eclipse-temurin:21-jre@sha256:6685f53f44eb3e4878625c6995e05384066e9d400df2eb18fcc7888740492ec7
WORKDIR /app
RUN useradd --system --uid 10001 app
RUN mkdir -p /app/settings/model && chown -R 10001 /app/settings && chmod 700 /app/settings /app/settings/model

COPY --from=build /source/target/aifix-api-0.1.0-SNAPSHOT.jar /app/app.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
