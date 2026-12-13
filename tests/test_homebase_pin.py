"""Exercise the real source grant SQL and complete migration chain with fictional rows.

Upgrade the existing pre-0040 schema and verify that legacy consent and
encrypted recovery state are unchanged. No Worker, network or live data.
"""
import pathlib, re, sqlite3, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCE=(ROOT/'worker'/'homebase-pin.ts').read_text()
def sql(prefix):
    q=next(x for x in re.findall(r'`([^`]+)`',SOURCE) if x.startswith(prefix))
    for name in ('eligible','enrolled'):
        q=q.replace('${'+name+'}',re.search(r'const '+name+'="([^"]+)"',SOURCE).group(1))
    return q
class PersistentPinGrantTest(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.db.execute('PRAGMA foreign_keys=ON')
        migration=ROOT/'migrations'/'0040_homebase_pin_links.sql'
        for path in sorted((ROOT/'migrations').glob('*.sql')):
            if path.name < migration.name:
                self.db.executescript(path.read_text())
        for uid,h,s,p in (('a','h','s','p'),('b','other','t','q')):
            self.db.execute("INSERT INTO user(id,name,email,createdAt,updatedAt) VALUES(?,?,?,0,0)",(uid,uid,uid+'@test.invalid'))
            self.db.execute("INSERT INTO households(id,name,timezone,created_by,created_at) VALUES(?,?, 'UTC',?,'now')",(h,'Fictional circle',uid))
            self.db.execute("INSERT INTO household_members(household_id,user_id,role,joined_at) VALUES(?,?,'owner','now')",(h,uid))
            self.db.execute("INSERT OR REPLACE INTO household_member_classes(household_id,user_id,classification,updated_at) VALUES(?,?,'adult','now')",(h,uid))
            self.db.execute("INSERT INTO session(id,userId,token,expiresAt,createdAt,updatedAt) VALUES(?,?,?,1000000,0,0)",(s,uid,'fixture-session-'+s))
            self.db.execute("INSERT INTO passkey(id,publicKey,userId,credentialID,counter,deviceType,backedUp) VALUES(?,'fixture',?,?,0,'singleDevice',0)",(p,uid,'fixture-credential-'+p))
            self.db.execute("INSERT INTO account(id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES(?,?,'credential',?,'fixture-password-hash',0,0)",('account-'+uid,uid,uid))
            self.db.execute("INSERT INTO message_device_keys(user_id,public_jwk,created_at) VALUES(?,?,'now')",(uid,'fixture-key-'+uid))
            self.db.execute("INSERT INTO message_account_recovery(user_id,public_jwk,envelope_json,created_at) VALUES(?,?,?,'now')",(uid,'fixture-key-'+uid,'fixture-ciphertext-'+uid))
        self.db.execute("INSERT INTO homebase_care_links(id,household_id,user_id,session_id,challenge_hash,code_hash,expires_at,redeemed_at,schedule_enabled) VALUES('legacy','h','a','s','legacy-challenge','legacy-code',600000,1000,1)")
        tables=('homebase_care_links','account','message_device_keys','message_account_recovery','session','household_members')
        self.original={table:self.db.execute('SELECT * FROM '+table+' ORDER BY 1').fetchall() for table in tables}
        self.db.commit()
        self.db.executescript(migration.read_text())
        self.addCleanup(self.db.close)
    def enroll(self,id='link',h='h',u='a',s='s',now=1000):
        return self.db.execute(sql('INSERT INTO homebase_pin_links'),(id,'challenge','code'+id,now+600000,now,h,u,s,now)).fetchone()
    def redeem(self,id='link',now=1001):
        return self.db.execute(sql('UPDATE homebase_pin_links AS l'),(now,'challenge','code'+id,now,now)).fetchone()
    def access(self,id='link',h='h',u='a'):
        return self.db.execute(sql('SELECT l.id FROM homebase_pin_links'),(id,h,u)).fetchone()
    def test_durable_after_original_session_ends_but_not_before_redemption(self):
        self.assertIsNone(self.enroll(id='wrong',h='other'))
        self.assertEqual(self.enroll(),('link',))
        self.assertIsNone(self.access())
        self.assertEqual(self.redeem(),('link','h','a'))
        self.assertIsNone(self.redeem())
        self.db.execute("DELETE FROM session WHERE id='s'")
        self.assertEqual(self.access(),('link',))
        self.assertIsNone(self.access(h='other'))
        self.assertIsNone(self.access(u='b'))
        self.db.execute("DELETE FROM passkey WHERE id='p'")
        self.assertIsNone(self.access())
        self.db.execute("INSERT INTO passkey(id,publicKey,userId,credentialID,counter,deviceType,backedUp) VALUES('new','fixture','a','new-credential',0,'singleDevice',0)")
        self.assertIsNone(self.access())
    def test_pending_grant_cannot_redeem_after_session_loss_or_code_expiry(self):
        self.enroll()
        self.assertIsNone(self.redeem(now=601000))
        self.db.execute("DELETE FROM session WHERE id='s'")
        self.assertIsNone(self.redeem())
    def test_membership_loss_and_classification_changes_revoke(self):
        self.enroll();self.redeem()
        self.db.execute("UPDATE household_member_classes SET classification='teen' WHERE user_id='a'")
        self.assertIsNone(self.access())
        self.db.execute("UPDATE household_member_classes SET classification='adult' WHERE user_id='a'")
        self.assertIsNone(self.access())
        self.enroll(id='next');self.redeem(id='next')
        self.db.execute("DELETE FROM household_members WHERE household_id='h' AND user_id='a'")
        self.db.execute("INSERT INTO household_members(household_id,user_id,role,joined_at) VALUES('h','a','owner','now')")
        self.db.execute("INSERT OR REPLACE INTO household_member_classes(household_id,user_id,classification,updated_at) VALUES('h','a','adult','now')")
        self.assertIsNone(self.access(id='next'))

    def test_upgrade_preserves_legacy_and_recovery_rows(self):
        for table,rows in self.original.items():
            self.assertEqual(self.db.execute('SELECT * FROM '+table+' ORDER BY 1').fetchall(),rows)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM homebase_pin_links').fetchone(),(0,))
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(),[])
        self.assertEqual(self.db.execute('PRAGMA integrity_check').fetchone(),('ok',))

    def test_password_change_revokes_pending_and_redeemed_only_for_actor(self):
        self.enroll();self.redeem()
        self.enroll(id='pending')
        self.enroll(id='other-link',h='other',u='b',s='t');self.redeem(id='other-link')
        self.db.execute("UPDATE account SET updatedAt=1,password=password WHERE userId='a'")
        self.assertEqual(self.access(),('link',))
        self.db.execute("UPDATE account SET password='replacement-fixture-hash' WHERE userId='a'")
        self.assertIsNone(self.access())
        self.assertIsNone(self.redeem(id='pending'))
        self.assertEqual(self.access(id='other-link',h='other',u='b'),('other-link',))
        self.assertEqual(self.db.execute("SELECT revoked_at FROM homebase_care_links WHERE id='legacy'").fetchone(),(None,))
        self.enroll(id='new');self.redeem(id='new')
        self.db.execute("DELETE FROM account WHERE userId='a'")
        self.assertIsNone(self.access(id='new'))

    def test_recovery_key_change_revokes_atomically_without_touching_other_data(self):
        self.enroll();self.redeem()
        self.enroll(id='other-link',h='other',u='b',s='t');self.redeem(id='other-link')
        self.db.commit()
        self.db.execute("UPDATE message_device_keys SET public_jwk='fixture-next' WHERE user_id='a'")
        self.assertIsNone(self.access())
        self.db.rollback()
        self.assertEqual(self.access(),('link',))
        self.db.execute("UPDATE message_device_keys SET public_jwk='fixture-next' WHERE user_id='a'")
        self.db.execute("UPDATE message_account_recovery SET public_jwk='fixture-next',envelope_json='replacement-ciphertext' WHERE user_id='a'")
        self.assertIsNone(self.access())
        self.assertEqual(self.access(id='other-link',h='other',u='b'),('other-link',))
        self.assertEqual(self.db.execute("SELECT public_jwk,envelope_json FROM message_account_recovery WHERE user_id='a'").fetchone(),('fixture-next','replacement-ciphertext'))
        self.assertEqual(self.db.execute("SELECT public_jwk,envelope_json FROM message_account_recovery WHERE user_id='b'").fetchone(),('fixture-key-b','fixture-ciphertext-b'))
        self.enroll(id='new');self.redeem(id='new')
        self.db.execute("UPDATE message_account_recovery SET envelope_json='another-fixture-envelope' WHERE user_id='a'")
        self.assertIsNone(self.access(id='new'))
