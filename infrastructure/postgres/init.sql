-- Local demo credentials only. The server does not need a superuser.
CREATE ROLE mp_app LOGIN PASSWORD 'course-local';
GRANT CONNECT, CREATE ON DATABASE mp_course TO mp_app;
ALTER ROLE postgres PASSWORD NULL;
