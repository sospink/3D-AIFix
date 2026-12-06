package com.reform.platform;

import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.classes;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.source.tree.LiteralTree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.TreeScanner;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import javax.tools.ToolProvider;
import org.apache.ibatis.annotations.Mapper;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcOperations;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.RestController;

/**
 * Protect the refactor boundaries: framework JDBC may remain inside Spring, but application
 * controllers and services must never silently grow a second persistence implementation.
 */
class BackendArchitectureTest {
    private static final JavaClasses CLASSES =
            new ClassFileImporter()
                    .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
                    .importPackages("com.reform.platform");

    @Test
    void controllersDoNotOwnPersistenceOrTransactions() {
        classes()
                .that()
                .areAnnotatedWith(RestController.class)
                .should()
                .resideInAPackage("..controller..")
                .check(CLASSES);
        classes()
                .that()
                .areAnnotatedWith(Mapper.class)
                .should()
                .resideInAPackage("..mapper..")
                .check(CLASSES);
        noClasses()
                .that()
                .areAnnotatedWith(RestController.class)
                .should()
                .dependOnClassesThat()
                .areAssignableTo(JdbcOperations.class)
                .check(CLASSES);
        noClasses()
                .that()
                .areAnnotatedWith(RestController.class)
                .should()
                .dependOnClassesThat()
                .areAnnotatedWith(Mapper.class)
                .check(CLASSES);
        List<String> transactions = new ArrayList<>();
        for (var type : CLASSES) {
            if (!type.isAnnotatedWith(RestController.class)) continue;
            for (var method : type.getMethods()) {
                if (method.isAnnotatedWith(Transactional.class))
                    transactions.add(method.getFullName());
            }
        }
        assertTrue(
                transactions.isEmpty(),
                "Move transaction boundaries into services: " + transactions);
    }

    @Test
    void applicationServicesDoNotUseJdbcTemplate() {
        noClasses()
                .that()
                .resideOutsideOfPackage("..mapper..")
                .should()
                .dependOnClassesThat()
                .areAssignableTo(JdbcOperations.class)
                .check(CLASSES);
    }

    @Test
    void controllersDoNotCallOtherControllers() {
        noClasses()
                .that()
                .areAnnotatedWith(RestController.class)
                .should()
                .dependOnClassesThat()
                .areAnnotatedWith(RestController.class)
                .check(CLASSES);
    }

    @Test
    void executableSqlLiteralsStayInMappers() throws IOException {
        var compiler = ToolProvider.getSystemJavaCompiler();
        var violations = new ArrayList<String>();
        try (var paths = Files.walk(Path.of("src/main/java"));
                var manager = compiler.getStandardFileManager(null, null, null)) {
            var sources =
                    paths.filter(p -> p.toString().endsWith(".java"))
                            .filter(p -> !p.toString().contains("/mapper/"))
                            .map(Path::toFile)
                            .toList();
            var task =
                    (JavacTask)
                            compiler.getTask(
                                    null,
                                    manager,
                                    null,
                                    List.of("-proc:none", "-encoding", "UTF-8"),
                                    null,
                                    manager.getJavaFileObjectsFromFiles(sources));
            for (var unit : task.parse()) {
                new TreeScanner<Void, Void>() {
                    @Override
                    public Void visitLiteral(LiteralTree tree, Void ignored) {
                        if (tree.getValue() instanceof String text
                                && text.matches(
                                        "(?is)\\s*(SELECT\\s+.+\\s+FROM\\s+.*"
                                                + "|INSERT\\s+INTO\\s+.*|UPDATE\\s+\\w+\\s+SET\\s+.*"
                                                + "|DELETE\\s+FROM\\s+.*)")) {
                            violations.add(
                                    unit.getSourceFile().getName()
                                            + ": "
                                            + text.substring(0, Math.min(70, text.length())));
                        }
                        return super.visitLiteral(tree, ignored);
                    }
                }.scan(unit, null);
            }
        }
        assertTrue(violations.isEmpty(), "SQL belongs in mapper XML/annotations: " + violations);
    }

    @Test
    void everyMapperXmlBelongsToAnActualRegisteredMapper() throws Exception {
        var namespacePattern = Pattern.compile("<mapper\\s+namespace=\"([^\"]+)\"");
        try (var paths = Files.walk(Path.of("src/main/resources/mapper"))) {
            for (var file : paths.filter(p -> p.toString().endsWith(".xml")).toList()) {
                var namespace = namespacePattern.matcher(Files.readString(file));
                assertTrue(namespace.find(), "Missing mapper namespace in " + file);
                var type = Class.forName(namespace.group(1));
                assertTrue(
                        type.isInterface() && type.isAnnotationPresent(Mapper.class),
                        "Dead XML or unregistered mapper: " + file);
            }
        }
    }
}
