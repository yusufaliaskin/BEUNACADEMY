#!/usr/bin/env python3
"""Read-only connection preflight. Never dumps data, modifies the server, or logs a password.

The Windows generic credential BEUN Academy:database-backup must contain the
linked project's session-pooler database password as UTF-16 text. The optional
BEUN_DB_CA_CERT environment variable points to the project's trusted CA file;
otherwise PostgreSQL 17 uses its SSL implementation's system CA roots.
"""
import ctypes
import hashlib
import json
import os
import subprocess
import sys
from ctypes import wintypes
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
PSQL = ROOT / 'artifacts/tools/postgresql-17.12-portable/verified-17.12-4/pgsql/bin/psql.exe'
PSQL_SHA256 = '7c3c515e018de705626393b5cf26d9b0687226f4f7d0fc830e5a8661a4a3084d'
TARGET = 'BEUN Academy:database-backup'
# Public project identifier and official session-pooler endpoint, pinned independently
# of mutable linked-project files to prevent redirecting the credential.
EXPECTED_REF = 'uyallpcykygkdcezpgym'
EXPECTED_HOST = 'aws-1-eu-west-1.pooler.supabase.com'

class CREDENTIAL(ctypes.Structure):
    _fields_ = [('Flags',wintypes.DWORD),('Type',wintypes.DWORD),('TargetName',wintypes.LPWSTR),
                ('Comment',wintypes.LPWSTR),('LastWritten',wintypes.FILETIME),
                ('CredentialBlobSize',wintypes.DWORD),('CredentialBlob',ctypes.POINTER(ctypes.c_ubyte)),
                ('Persist',wintypes.DWORD),('AttributeCount',wintypes.DWORD),('Attributes',ctypes.c_void_p),
                ('TargetAlias',wintypes.LPWSTR),('UserName',wintypes.LPWSTR)]

def fail(message):
    print('BLOCKED: '+message)
    raise SystemExit(2)

def validate_endpoint(ref, linked, url):
    return (ref == EXPECTED_REF and isinstance(linked, dict) and EXPECTED_REF in linked.values()
            and url.scheme in ('postgres','postgresql') and url.hostname == EXPECTED_HOST
            and url.port == 5432 and url.username == 'postgres.'+EXPECTED_REF
            and url.password is None and url.path == '/postgres' and not url.query and not url.fragment)


def validate_credential_username(username):
    return username == 'postgres.'+EXPECTED_REF


def main():
    if os.name != 'nt': fail('Windows Credential Manager is required')
    if not PSQL.is_file() or hashlib.sha256(PSQL.read_bytes()).hexdigest() != PSQL_SHA256:
        fail('verified local PostgreSQL client is missing or has changed')
    temp = ROOT / 'supabase/.temp'
    try:
        ref = (temp/'project-ref').read_text(encoding='utf-8').strip()
        linked = json.loads((temp/'linked-project.json').read_text(encoding='utf-8'))
        url = urlsplit((temp/'pooler-url').read_text(encoding='utf-8').strip())
    except (OSError, ValueError): fail('linked project metadata unavailable')
    try:
        valid_endpoint = validate_endpoint(ref, linked, url)
    except ValueError:
        valid_endpoint = False
    if not valid_endpoint: fail('linked session pooler metadata does not match pinned project and host')
    ca = os.environ.get('BEUN_DB_CA_CERT','system')
    if ca != 'system' and not Path(ca).is_file(): fail('BEUN_DB_CA_CERT does not point to a CA file')
    advapi=ctypes.WinDLL('Advapi32.dll',use_last_error=True)
    read=advapi.CredReadW; read.argtypes=[wintypes.LPCWSTR,wintypes.DWORD,wintypes.DWORD,ctypes.POINTER(ctypes.POINTER(CREDENTIAL))];read.restype=wintypes.BOOL
    free=advapi.CredFree;free.argtypes=[ctypes.c_void_p]
    ptr=ctypes.POINTER(CREDENTIAL)()
    if not read(TARGET,1,0,ctypes.byref(ptr)):
        err=ctypes.get_last_error()
        if err==1168: fail('Windows generic credential BEUN Academy:database-backup is absent')
        fail('Windows Credential Manager read failed (code '+str(err)+')')
    try:
        c=ptr.contents
        if not validate_credential_username(c.UserName):
            fail('credential username does not match pinned session-pooler user')
        if not c.CredentialBlob or c.CredentialBlobSize==0 or c.CredentialBlobSize%2:
            fail('credential does not contain a UTF-16 password')
        try: password=ctypes.string_at(c.CredentialBlob,c.CredentialBlobSize).decode('utf-16-le').rstrip('\x00')
        except UnicodeDecodeError: fail('credential does not contain a UTF-16 password')
        if not password or '\x00' in password or '\n' in password or '\r' in password:
            fail('credential password format invalid')
        env={k:v for k,v in os.environ.items() if not k.upper().startswith(('PG','SSL_CERT_'))}
        env.update({'PGHOST':url.hostname,'PGPORT':'5432','PGDATABASE':'postgres',
                    'PGUSER':url.username,'PGPASSWORD':password,'PGSSLMODE':'verify-full',
                    'PGSSLROOTCERT':ca,'PGCONNECT_TIMEOUT':'10','PGOPTIONS':'-c default_transaction_read_only=on'})
        query="""select current_database()='postgres', current_setting('transaction_read_only')='on',
          current_setting('server_version_num')::int >= 170000,
          (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
           where n.nspname in ('public','auth','storage') and c.relkind in ('r','p')
             and not has_table_privilege(current_user,c.oid,'SELECT')),
          (select rolbypassrls or rolsuper from pg_roles where rolname=current_user);"""
        try:
            # Supavisor's session pooler drops the PGOPTIONS startup parameter, so
            # enforce the read-only session with an explicit SET before the probe.
            p=subprocess.run([str(PSQL),'-X','-w','-q','-v','ON_ERROR_STOP=1','-A','-t','-F','|',
                              '-c','SET default_transaction_read_only=on;','-c',query],
                             env=env,capture_output=True,text=True,timeout=20,creationflags=subprocess.CREATE_NO_WINDOW)
        except subprocess.TimeoutExpired: fail('TLS connection preflight timed out')
        finally: env.pop('PGPASSWORD',None)
        if p.returncode: fail('TLS/database authentication preflight failed; inspect certificate and access with administrator')
        parts=p.stdout.strip().split('|')
        if len(parts)!=5 or parts[:3]!=['t','t','t'] or not parts[3].isdigit() or parts[4] not in ('t','f'):
            fail('unexpected database fingerprint or read-only session')
        print('PASS linked session pooler, hostname-verified TLS, PostgreSQL 17+, read-only session')
        print('public/auth/storage tables without SELECT:',parts[3])
        print('role bypasses row security:',parts[4]=='t')
        print('Backup, all object privileges, restore, Auth service config and Storage bytes remain unverified.')
    finally:
        free(ptr)

if __name__ == '__main__': main()
