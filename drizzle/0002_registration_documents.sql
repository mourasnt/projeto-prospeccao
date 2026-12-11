CREATE TABLE registration_documents (
 id TEXT PRIMARY KEY,
 registration_id TEXT NOT NULL REFERENCES registrations(id),
 category TEXT NOT NULL CHECK(category IN ('cnh','crlv','antt','residencia')),
 name TEXT NOT NULL,
 content_type TEXT NOT NULL,
 size INTEGER NOT NULL,
 storage_key TEXT NOT NULL UNIQUE,
 created_at TEXT NOT NULL
);
CREATE INDEX registration_documents_registration ON registration_documents(registration_id);
