# Module 5: Admin Dashboard, Analytics and Operations
## UML Analysis and Design Diagrams

- **Project:** IS2901 Software Development Project · ScamShield
- **Group:** Byte Brigade · University of Moratuwa, Faculty of Information Technology
- **Author:** Vishmi Himaya (@Vish-Himaya) · Index No: 245027T
- **Module:** Module 5 (Admin & Operations) & Module 6 Coordinator

---

## 1. Use Case Diagram

```mermaid
flowchart LR
    subgraph Actors
        Admin["Administrator<br/>(Full Access)"]
        Support["Support Agent<br/>(Restricted Access)"]
    end

    subgraph ScamShield_Module5["Module 5: Admin & Operations System Boundary"]
        UC1["UC-01: View Executive Overview (M5-14)"]
        UC2["UC-02: Monitor Business & Revenue Analytics (M5-03, M5-05)"]
        UC3["UC-03: Analyze AI Scam Threat Patterns (M5-04)"]
        UC4["UC-04: Search & Inspect User Accounts (M5-09)"]
        UC5["UC-05: Suspend / Reactivate Subscription (M5-10)"]
        UC6["UC-06: Add Internal Support Note (M5-09)"]
        UC7["UC-07: Review Append-Only Audit Log (M5-11)"]
        UC8["UC-08: Export Analytics to CSV (M5-07)"]
        UC9["UC-09: Manage Support Tickets & Feedback (M5-12)"]
        UC10["UC-10: Review Module 6 Safety Score Cohorts (M6-05)"]
    end

    %% Admin Connections
    Admin --> UC1
    Admin --> UC2
    Admin --> UC3
    Admin --> UC4
    Admin --> UC5
    Admin --> UC6
    Admin --> UC7
    Admin --> UC8
    Admin --> UC9
    Admin --> UC10

    %% Support Connections
    Support --> UC1
    Support --> UC4
    Support --> UC6
    Support --> UC9

```

---

## 2. Activity Diagram: Subscription Moderation & Audit Logging

Support can read revenue. Administrators can suspend and reactivate eligible subscriptions (M5-OD-01). Suspension blocks checker access while login and history remain available (FR04). The schema steward applied and verified the audit SQL on the shared database as of 11 December 2026 (FR05).

This diagram illustrates how an administrator suspends a subscription while enforcing Role-Based Access Control and generating an append-only audit log.

```mermaid
flowchart TD
    Start([Admin navigates to User Management]) --> SearchUser[Enter search term / filter by plan or status]
    SearchUser --> SelectUser[Select target user record]
    SelectUser --> InspectProfile[Inspect metadata: plan, joined date, check count]
    InspectProfile --> CheckZeroKnowledge{"Check Privacy Boundary"}
    CheckZeroKnowledge -->|Strict Enforcement| ShieldVault["Zero Raw-Content Access:<br/>Passwords and messages remain hidden"]
    
    ShieldVault --> ClickSuspend[Click 'Suspend Subscription']
    ClickSuspend --> CheckRole{"Check User Role (RBAC)"}
    
    CheckRole -->|Role != Admin| AccessDenied[Display RBAC Error Modal: 'Only Admin can suspend or reactivate']
    AccessDenied --> EndFailure([Operation Terminated])
    
    CheckRole -->|Role == Admin| OpenModal[Open Moderation Confirmation Modal]
    OpenModal --> InputReason[Admin enters mandatory audit justification]
    InputReason --> SubmitAction[Submit Suspension]
    
    SubmitAction --> UpdateDB[Set subscription status to 'Suspended']
    UpdateDB --> CreateAudit[Create append-only audit record in public.audit_logs]
    CreateAudit --> StampMetadata[Record: AdminEmail, Timestamp, TargetEmail, Justification, IP]
    StampMetadata --> RefreshUI[Update User Management table and Needs Attention badge]
    RefreshUI --> EndSuccess([Suspension Complete & Logged])
```

---

## 3. Sequence Diagram: Analytics Generation & Privacy Sanitization

Illustrates how Module 5 requests system telemetry while enforcing privacy boundaries.

```mermaid
sequenceDiagram
    autonumber
    actor Admin as Administrator
    participant UI as Admin Dashboard (Next.js)
    participant API as Admin Analytics API
    participant M2 as M2 Auth & Subscriptions
    participant M4 as M4 Scam Pipeline
    participant DB as Supabase PostgreSQL

    Admin->>UI: Opens /admin/analytics
    UI->>API: GET /api/admin/analytics (Token, Role: Admin)
    API->>DB: Verify Admin JWT & Role claim
    
    par Query Business Data
        API->>M2: Request subscriber counts by plan (Sentinel, Guardian, Aegis)
        M2-->>API: Active counts & mock billing totals (NO card info)
    and Query Funnel Telemetry
        API->>DB: Query funnel events (M1 step progression)
        DB-->>API: Aggregated step counts (1430 -> 610 -> 290 -> 120)
    and Query Scam Threat Intelligence
        API->>M4: Request scan category metadata (X-13 codes)
        Note over M4,API: Sanitization Barrier: Raw message text is NEVER returned
        M4-->>API: Threat counts: phishing (410), romance_scam (230), fake_invoice (170)
    end

    API->>API: Aggregate MRR, conversion rates, and retention cohorts
    API-->>UI: Return sanitized JSON analytics payload
    UI->>Admin: Render interactive Recharts and KPI cards
```

---

## 4. Entity-Relationship (ER) & Schema Diagram

This diagram shows foreign keys in the deployed 0001–0010 model and the proposed 0011 assignee change. Directory and aggregate results are functions, with no M5 views or event tables.

```mermaid
erDiagram
    AUTH_USERS {
        uuid id PK
    }
    SUBSCRIPTIONS {
        uuid user_id PK,FK
    }
    SUPPORT_TICKETS {
        uuid id PK
        text ticket_number UK
        uuid user_id FK
        uuid assigned_to FK
        text user_email
        text subject
        text category
        text status
        text priority
        text internal_notes
        timestamptz created_at
        timestamptz updated_at
    }
    SUPPORT_MESSAGES {
        uuid id PK
        uuid ticket_id FK
        uuid author_id FK
        text author_type
        text body
        timestamptz created_at
    }
    M5_SUBSCRIPTION_SUSPENSIONS {
        uuid user_id PK,FK
        text previous_status
        text plan
        text billing_cycle
        timestamptz started_at
        timestamptz renews_at
        timestamptz cancelled_at
    }
    AUDIT_LOGS {
        uuid id PK
        uuid admin_id "historical actor UUID"
        uuid target_user_id "historical target UUID"
        text admin_email
        text admin_role
        text action
        text target_identifier
        text details
        text ip_address
        text user_agent
        timestamptz created_at
    }
    AUTH_USERS |o--o{ SUPPORT_TICKETS : "owns, delete cascades"
    AUTH_USERS |o--o{ SUPPORT_TICKETS : "assigned, 0011 proposes delete set null"
    AUTH_USERS |o--o{ SUPPORT_MESSAGES : "authors, delete sets null"
    SUPPORT_TICKETS ||--o{ SUPPORT_MESSAGES : "contains, delete cascades"
    AUTH_USERS ||--o| SUBSCRIPTIONS : "owns, delete cascades"
    SUBSCRIPTIONS ||--o| M5_SUBSCRIPTION_SUSPENSIONS : "has snapshot, delete cascades"
```

Audit entries intentionally have no foreign keys to Auth users. Migration 0012 changes function permissions and calendar boundaries. Migration 0013 adds a steward-only function. Neither adds a table relationship.

## Backend read and audited write paths

```mermaid
sequenceDiagram
    actor Staff
    participant Screen as Admin screen
    participant API as Admin route
    participant Auth as Supabase Auth
    participant DB as PostgreSQL
    Staff->>Screen: Search or request an export
    Screen->>API: Send filters with session cookie
    API->>Auth: Verify user and application role
    API->>DB: Request approved fields or an audited export
    DB->>DB: Recheck role and append export audit entry
    DB-->>API: Return records or fail the operation
    API-->>Screen: Render a page, download CSV, or show an error
```

Ticket resolution uses the same verification path. PostgreSQL locks the ticket, updates its status and appends the audit row in a single transaction. A retry against an already resolved ticket returns the resolved state without a second audit row.

## Signup overview and support inbox

```mermaid
sequenceDiagram
    actor Staff
    participant Screen as Existing admin screen
    participant API as Verified staff route
    participant DB as PostgreSQL
    Staff->>Screen: Choose signup range
    Screen->>API: GET analytics for 7, 30 or 90 days
    API->>DB: Read signup buckets and current statuses
    DB-->>Screen: Return aggregate chart values
    Staff->>API: Export overview CSV as administrator
    API->>DB: Prepare aggregate report and append audit entry
    DB-->>Screen: Allow download after audit commit
    Staff->>API: Resolve a support ticket
    API->>DB: Update ticket and append audit entry atomically
    DB-->>Screen: Refresh filtered ticket list
```

## Subscription moderation and in-app conversations

```mermaid
sequenceDiagram
    actor Administrator
    participant API as M5 server route
    participant DB as PostgreSQL
    participant M2 as Existing entitlement check
    Administrator->>API: Suspend or restore with a reason
    API->>API: Verify Auth session and administrator permission
    API->>DB: Call service-only moderation procedure
    DB->>DB: Recheck actor role and lock subscription
    DB->>DB: Update M2 status and append audit in one transaction
    M2->>DB: Read existing subscription status for new checks
```

```mermaid
sequenceDiagram
    actor Customer
    actor Staff
    participant DB as Ticket and message procedures
    Customer->>DB: Submit with verified session
    DB->>DB: Insert owner ticket and first message atomically
    Staff->>DB: Reply or resolve with verified staff session
    DB->>DB: Save staff action and audit entry in one transaction
    Customer->>DB: Read only their own conversations
```
