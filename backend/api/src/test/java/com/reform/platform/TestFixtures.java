package com.reform.platform;

import org.springframework.jdbc.core.JdbcTemplate;

final class TestFixtures {
    private TestFixtures() {}

    static void reset(JdbcTemplate db) {
        db.update("DELETE FROM archive_blockchain_evidence");
        for (String table :
                new String[] {
                    "exhibit_generation_stages",
                    "exhibit_heads",
                    "exhibit_versions",
                    "exhibit_files",
                    "repair_suggestions",
                    "repair_feedback_actions",
                    "asset_working_actions",
                    "vision_requests",
                    "project_download_policies",
                    "upload_staging_objects",
                    "upload_session_chunks",
                    "upload_sessions",
                    "repair_template_revisions",
                    "repair_templates",
                    "asset_references",
                    "asset_version_contexts",
                    "archives",
                    "review_decisions",
                    "asset_files",
                    "repair_plans",
                    "asset_versions",
                    "assets",
                    "task_runs",
                    "project_members",
                    "projects",
                    "worker_nodes",
                    "audit_events"
                }) db.update("DELETE FROM " + table);
        db.update("DELETE FROM app_users WHERE username<>'admin'");
        db.update(
                "UPDATE app_users SET role_name='ADMIN',enabled=true,deleted=false,display_name='管理员' WHERE username='admin'");
        for (String name : new String[] {"alice", "bob", "editor", "reviewer", "viewer"})
            db.update(
                    "INSERT INTO app_users(username,password_hash,role_name,display_name,enabled) VALUES(?,'unused-in-mocked-auth','MEMBER',?,true)",
                    name,
                    name);
    }
}
