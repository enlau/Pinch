Pinch API is a Postman style API development application built with React, TypeScript, and Laravel. Users can compose requests in multiple tabs, organize them into shared workspaces and collections, manage encrypted environment variables, and inspect HTTP responses and timing data. The backend provides authenticated REST endpoints, a controlled HTTP request proxy, and durable background collection runs with status, header, and JSON path assertions. PostgreSQL stores workspace data and execution history, while Redis and Horizon coordinate queued work.

What the application does

•  Build and send requests. Compose methods, URLs, headers, query parameters, authentication, and JSON, raw, form, multipart, or binary bodies in a multi tab studio.

•  Inspect responses. View raw bodies, navigable JSON, status and headers, timing diagnostics, and performance profiles.

•  Organize team data. Create workspaces, collections, folders, saved requests, and environments with owner, admin, editor, and viewer permissions.

•  Keep work across sessions. Synchronize authenticated workspace data with the API and recover local drafts through IndexedDB.

•  Protect variables. Store environment values encrypted and expose only metadata through write only API resources.

•  Automate checks. Run saved collections in background jobs with idempotency, execution history, and declarative status, header, and JSON path assertions.

Engineering design

•  Tenant boundaries. Workspace scoped access checks and database relationships isolate each team’s data.

•  Safe execution. The proxy rejects private destinations, pins resolved public IP addresses, limits response sizes, and records microsecond transfer timings.

•  Reliable updates. ETag revision checks prevent stale edits; Redis leases and fencing tokens coordinate collection workers.

Technology stack

The frontend and API are separate applications with a shared authenticated workspace contract.

Frontend - React 19, TypeScript 6, React Router 7	Request studio, typed UI, and client routing

Interface - Tailwind CSS 4, Zustand 5, Lucide React	Visual system, focused state stores, and icons

Browser tooling - Vite 8, Zod 4, Web Workers, IndexedDB	Builds, validation, JSON processing, and draft recovery

Backend 

PHP 8.3+, Laravel 13, Eloquent	Versioned REST API, actions, policies, and models

Identity - Laravel Sanctum - Session authentication and API tokens

Database - PostgreSQL	Users, workspaces, collections, saved requests, environments, and run history

Queues	Redis, Laravel queues, Horizon	Background collection execution and worker supervision

HTTP engine - Guzzle, native cURL	Outbound requests, destination controls, and timing metrics

Encryption	PHP Sodium	Authenticated encryption for variables and run snapshots

Verification - Pest, PHPUnit, Vitest, Playwright	API, frontend, and browser tests

Code quality - Laravel Pint, Larastan, ESLint	Formatting, static analysis, and linting

Project structure

Front-End is made with React/Typescript, it handles state stores, API adapters, and browser tests. Backend contains the Laravel REST API, PostgreSQL migrations, HTTP proxy, vault, and queued runner.