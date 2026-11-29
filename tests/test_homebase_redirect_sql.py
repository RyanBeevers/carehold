import pathlib,re,sqlite3,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
class Fixture(unittest.TestCase):
 def setUp(self):
  self.db=sqlite3.connect(':memory:')
  self.db.execute('PRAGMA foreign_keys=ON')
  for p in sorted((ROOT/'migrations').glob('*.sql')):self.db.executescript(p.read_text())
  self.db.execute("INSERT INTO homebase_redirect_requests(id,verifier_hash,browser_hash,home_account,home_household,expires_at) VALUES('r','digest','browser','Fixture account','Fixture household',600)")
  self.source=(ROOT/'worker/homebase-redirect.ts').read_text()
 def query(self,prefix):
  sql=next(q for q in re.findall(r'db\.prepare\(`([^`]+)`\)',self.source) if q.startswith(prefix))
  variables=dict(re.findall(r'const (scopeSql|sessionExpiry|liveSession|adult)="([^"]+)";',self.source))
  return re.sub(r'\$\{(\w+)\}',lambda m:variables[m.group(1)],sql)
class RedirectTest(Fixture):
 def setUp(self):
  super().setUp()
  self.db.execute("INSERT INTO user(id,name,email,createdAt,updatedAt) VALUES('u','Fixture adult','fixture@invalid.example',0,0)")
  self.db.execute("INSERT INTO households(id,name,timezone,created_by,created_at) VALUES('h','Fixture circle','UTC','u','2026-01-01')")
  self.db.execute("INSERT INTO household_members(household_id,user_id,role,joined_at) VALUES('h','u','owner','2026-01-01')")
  self.db.execute("INSERT OR REPLACE INTO household_member_classes(household_id,user_id,classification,updated_at) VALUES('h','u','adult','2026-01-01')")
  self.db.execute("INSERT INTO session(id,userId,token,expiresAt,createdAt,updatedAt) VALUES('s','u','fixture-token',1000,0,0)")
  self.db.execute("INSERT INTO passkey(id,publicKey,userId,credentialID,counter,deviceType,backedUp) VALUES('p','fixture','u','credential',0,'singleDevice',0)")
 def approve(self):
  return self.db.execute(self.query('INSERT INTO homebase_care_links'),('link','code',601,'s','u','h','r','browser',1,1)).rowcount
 def test_deadline_cannot_be_extended(self):
  self.assertEqual(self.approve(),1)
  self.db.execute("UPDATE homebase_redirect_requests SET approved_link_id='link' WHERE id='r'")
  review=self.query('SELECT a.name AS account,h.name AS household,l.expires_at')
  redeem=self.query('UPDATE homebase_care_links SET redeemed_at=?')
  self.assertEqual(self.db.execute(review,('r','digest',2,2,2)).fetchone(),('Fixture adult','Fixture circle',601))
  self.assertIsNone(self.db.execute(redeem,(3,'r','digest',3,3,'digest',602,3)).fetchone())
  self.assertEqual(self.db.execute(redeem,(3,'r','digest',3,3,'digest',601,3)).fetchone(),('link','h','u',601))
  self.assertIsNone(self.db.execute(redeem,(4,'r','digest',4,4,'digest',601,4)).fetchone())
  self.assertEqual(self.db.execute("SELECT expires_at FROM homebase_care_links WHERE id='link'").fetchone(),(601,))
 def test_adult_passkey_and_membership_required(self):
  self.db.execute("DELETE FROM passkey WHERE userId='u'")
  self.assertEqual(self.approve(),0)
  self.db.execute("INSERT INTO passkey(id,publicKey,userId,credentialID,counter,deviceType,backedUp) VALUES('p','fixture','u','credential',0,'singleDevice',0)")
  self.db.execute("UPDATE household_member_classes SET classification='teen' WHERE user_id='u'")
  self.assertEqual(self.approve(),0)

if __name__=='__main__':unittest.main()
