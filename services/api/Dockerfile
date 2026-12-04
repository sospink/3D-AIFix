FROM maven:3.9.12-eclipse-temurin-21 AS build
WORKDIR /source
COPY services/api/pom.xml ./pom.xml
RUN mvn -q dependency:go-offline
COPY services/api/src ./src
RUN mvn -q -DskipTests package
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --uid 10001 app
COPY --from=build /source/target/aifix-api-0.1.0-SNAPSHOT.jar /app/app.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
