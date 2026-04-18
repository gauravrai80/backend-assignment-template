# Waygood Study Abroad Backend Assignment

This repository is a completed backend-focused submission for the Waygood MERN Stack Backend Developer Intern assignment.

The backend includes:

- JWT authentication with hashed passwords
- university and program discovery APIs with filtering, sorting, and pagination
- MongoDB aggregation-based recommendations
- application workflow management with duplicate prevention and status history
- Redis-backed caching with in-memory fallback
- Jest and Supertest coverage for critical API flows

## Assignment Coverage

### 1. Authentication and Security

Implemented APIs:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`

Security details:

- passwords are hashed with `bcryptjs`
- JWT bearer authentication protects private routes
- `JWT_SECRET` is required outside the test environment
- role-aware access is supported for `student` and `counselor`

Main files:

- `backend/src/controllers/authController.js`
- `backend/src/middleware/authMiddleware.js`
- `backend/src/models/Student.js`

### 2. University and Program Discovery

Implemented APIs:

- `GET /api/universities`
- `GET /api/universities/popular`
- `GET /api/programs`

Supported capabilities:

- filtering by `country`, `field`, `intake`, `degreeLevel`, `partnerType`
- search with `q`
- pagination with `page` and `limit`
- sorting with `sort=ranking|tuition` and `order=asc|desc`

Example response shape:

```json
{
  "success": true,
  "count": 8,
  "page": 1,
  "data": []
}
```

Main files:

- `backend/src/controllers/programController.js`
- `backend/src/controllers/universityController.js`

### 3. Recommendation Engine

Implemented API:

- `GET /api/recommendations/:studentId`

The recommendation engine uses MongoDB aggregation and scores programs using:

- preferred country
- budget
- field of study
- intake
- IELTS score

The response includes recommendation records, match scores, and human-readable reasons.

Main files:

- `backend/src/controllers/recommendationController.js`
- `backend/src/services/recommendationService.js`

### 4. Application Workflow

Implemented APIs:

- `GET /api/applications`
- `POST /api/applications`
- `PATCH /api/applications/:id/status`
- `GET /api/applications/:id/history`

Workflow rules:

- duplicate applications are blocked for the same `student + program`
- valid transitions are enforced
- each status update is appended to `statusHistory`

Supported lifecycle:

- `applied -> reviewed -> accepted`
- `applied -> reviewed -> rejected`

Main files:

- `backend/src/controllers/applicationController.js`
- `backend/src/models/Application.js`

### 5. Performance and Optimization

Implemented optimizations:

- optional Redis cache layer
- in-memory cache fallback for local evaluation
- caching for high-read endpoints
- aggregation pipelines for ranked/filterable list endpoints
- query-oriented MongoDB indexes

Cached routes:

- `GET /api/universities`
- `GET /api/universities/popular`
- `GET /api/programs`
- `GET /api/dashboard/overview`

Indexing strategy:

- `Program`
  - `country + degreeLevel + field + tuitionFeeUsd`
  - `country + field + intakes + tuitionFeeUsd`
  - `university + field + intakes`
- `University`
  - text index on `name`, `country`, `city`
  - `country + partnerType + qsRanking`
  - `country + popularScore + qsRanking`
- `Application`
  - unique index on `student + program`
  - `student + status + createdAt`
  - `destinationCountry + status`

Main files:

- `backend/src/services/cacheService.js`
- `backend/src/models/Program.js`
- `backend/src/models/University.js`
- `backend/src/models/Application.js`

### 6. Testing

Implemented with Jest and Supertest:

- authentication flow tests
- application workflow tests
- discovery API tests
- recommendation API tests
- dashboard API tests

Covered scenarios include:

- duplicate registration
- invalid login
- missing auth token
- duplicate application prevention
- invalid application status transitions
- recommendation authorization checks
- dashboard cache hit and miss behavior
- discovery validation and cached responses

Test files:

- `backend/tests/auth.test.js`
- `backend/tests/application.test.js`
- `backend/tests/discovery.test.js`
- `backend/tests/recommendation.test.js`
- `backend/tests/dashboard.test.js`

## API Summary

### Public

- `GET /api/health`
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/universities`
- `GET /api/universities/popular`
- `GET /api/programs`

### Protected

- `GET /api/auth/me`
- `GET /api/recommendations/:studentId`
- `GET /api/applications`
- `POST /api/applications`
- `PATCH /api/applications/:id/status`
- `GET /api/applications/:id/history`
- `GET /api/dashboard/overview`

## Project Structure

```text
.
|-- backend
|   |-- src
|   |   |-- config
|   |   |-- controllers
|   |   |-- data
|   |   |-- middleware
|   |   |-- models
|   |   |-- routes
|   |   |-- scripts
|   |   |-- services
|   |   `-- utils
|   `-- tests
|-- frontend
|   `-- src
`-- docs
```

## Setup

### Backend

```bash
cd backend
npm install
cp .env.example .env
```

On Windows PowerShell, use:

```powershell
Copy-Item .env.example .env
```

Then set a real JWT secret in `.env`:

```env
JWT_SECRET=replace-with-a-long-random-secret
```

Start MongoDB, then run:

```bash
npm run seed
npm run dev
```

The API starts on `http://localhost:4000` by default.

### Frontend

```bash
cd frontend
npm install
npm run dev
```

## Running Tests

From the backend directory:

```bash
npm test
```

## Environment Variables

Defined in `backend/.env.example`:

- `PORT`
- `MONGODB_URI`
- `JWT_SECRET`
- `JWT_EXPIRES_IN`
- `CACHE_TTL_SECONDS`
- `REDIS_URL`
- `OPENAI_API_KEY`

Notes:

- `JWT_SECRET` is required for non-test runs
- `REDIS_URL` is optional
- if Redis is unavailable, the app falls back to in-memory caching

## Seed Data

The seed script creates sample:

- students
- universities
- programs
- applications

Sample credentials after seeding:

- `aarav@example.com` / `Candidate123!`
- `sara@example.com` / `Candidate123!`
- `counselor@example.com` / `Candidate123!`

## Assumptions

- application duplicate prevention is enforced at the `student + program` level
- application states are limited to `applied`, `reviewed`, `accepted`, and `rejected`
- recommendation scoring is rule-based and explainable rather than ML-based
- Redis is optional to keep local evaluation simple
- tests mock persistence and service layers instead of requiring a live MongoDB instance

## Architecture Notes

- controller code stays thin and pushes heavier matching logic into services where needed
- aggregation is used where sorting and filtering depend on related collection data
- caching is applied to read-heavy endpoints instead of mutation routes
- Mongoose schema indexes are added for the query patterns used by discovery, dashboard, and workflow APIs
