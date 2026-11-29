import pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
class CareRedirectBoundary(unittest.TestCase):
 def test_consent_after_recovery_gate_and_no_ledger_access(self):
  app=(ROOT/'src/App.tsx').read_text()
  self.assertLess(app.index('if(recoveryCompletedUser!==user.id)return'),app.index('<HomebaseRedirectConsent key='))
  self.assertLess(app.index('if(locked)return'),app.index('<HomebaseRedirectConsent key='))
  worker=(ROOT/'worker/homebase-redirect.ts').read_text()
  self.assertIn('expiresAt=now+600000',worker)
  self.assertIn('AND expires_at=? AND expires_at>?',worker)
  self.assertIn("classification='adult'",worker)
  self.assertIn('FROM passkey',worker)
  self.assertNotIn('readToday',worker)
  self.assertNotIn('medications',worker)
if __name__=='__main__':unittest.main()
