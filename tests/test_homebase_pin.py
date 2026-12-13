"""Exercise the actual PIN grant migration and SQL against a minimal synthetic source schema.

The complete Carehold migration chain and Worker integration are separate CI gates.
"""
import pathlib, re, sqlite3, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
SOURCE=(ROOT/'worker'/'homebase-pin.ts').read_text()
def sql(prefix):
    q=next(x for x in re.findall(r'`([^`]+)`',SOURCE) if x.startswith(prefix))
    for name in ('eligible','enrolled'):
        q=q.replace('${'+name+'}',re.search(r'const '+name+r'="([^"]+)"',SOURCE).group(1))
    return q
class PersistentPinGrantTest(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.db.executescript("""
        PRAGMA foreign_keys=ON;
        CREATE TABLE "user"(id TEXT PRIMARY KEY);
        CREATE TABLE households(id TEXT PRIMARY KEY);
        CREATE TABLE household_members(household_id TEXT,user_id TEXT,role TEXT);
        CREATE TABLE household_member_classes(household_id TEXT,user_id TEXT,classification TEXT);
        CREATE TABLE passkey(id TEXT PRIMARY KEY,userId TEXT);
        CREATE TABLE session(id TEXT PRIMARY KEY,userId TEXT,expiresAt INTEGER);
        INSERT INTO "user" VALUES('a'),('b');
        INSERT INTO households VALUES('h'),('other');
        INSERT INTO household_members VALUES('h','a','owner'),('other','b','owner');
        INSERT INTO household_member_classes VALUES('h','a','adult'),('other','b','adult');
        INSERT INTO passkey VALUES('p','a'),('q','b');
        INSERT INTO session VALUES('s','a',1000000),('t','b',1000000);
        """)
        self.db.executescript((ROOT/'migrations'/'0040_homebase_pin_links.sql').read_text())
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
        self.db.execute("INSERT INTO passkey VALUES('new','a')")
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
        self.db.execute("INSERT INTO household_members VALUES('h','a','owner')")
        self.assertIsNone(self.access(id='next'))
