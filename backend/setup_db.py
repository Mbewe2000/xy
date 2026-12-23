import os

import psycopg2
from dotenv import load_dotenv
from psycopg2 import sql


def main():
    load_dotenv()
    database = os.getenv("PGDATABASE", "personal_planner")
    connection = psycopg2.connect(
        dbname="postgres",
        host=os.getenv("PGHOST", "127.0.0.1"),
        port=os.getenv("PGPORT", "5433"),
        user=os.getenv("PGUSER", "postgres"),
        password=os.getenv("PGPASSWORD", "postgres"),
        connect_timeout=5,
    )
    try:
        connection.autocommit = True
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1 FROM pg_database WHERE datname = %s", (database,))
            if cursor.fetchone() is None:
                cursor.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(database)))
        print(f"PostgreSQL database ready: {database}")
    finally:
        connection.close()


if __name__ == "__main__":
    main()
