// Face ID / Touch ID for the web version (iPhone "Add to Home Screen").
// Uses WebAuthn with the phone's own authenticator only to unlock the app on
// this device: nothing is sent anywhere. The credential id is kept in
// localStorage next to the app's data.
(function () {
  var KEY = 'tsepi_bio_id';
  function rnd(n) { return crypto.getRandomValues(new Uint8Array(n)); }
  function toB64(buf) {
    var s = '';
    new Uint8Array(buf).forEach(function (b) { s += String.fromCharCode(b); });
    return btoa(s);
  }
  function fromB64(t) {
    return Uint8Array.from(atob(t), function (c) { return c.charCodeAt(0); });
  }
  window.tsepiBio = {
    available: async function () {
      try {
        return !!(window.PublicKeyCredential &&
          await PublicKeyCredential
            .isUserVerifyingPlatformAuthenticatorAvailable());
      } catch (e) { return false; }
    },
    register: async function () {
      try {
        var cred = await navigator.credentials.create({ publicKey: {
          challenge: rnd(32),
          rp: { name: 'Tsepi', id: location.hostname },
          user: { id: rnd(16), name: 'Tsepi', displayName: 'Tsepi' },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'discouraged'
          },
          attestation: 'none',
          timeout: 60000
        } });
        if (!cred) return false;
        localStorage.setItem(KEY, toB64(cred.rawId));
        return true;
      } catch (e) { return false; }
    },
    verify: async function () {
      var id = localStorage.getItem(KEY);
      if (!id) return false;
      try {
        var a = await navigator.credentials.get({ publicKey: {
          challenge: rnd(32),
          rpId: location.hostname,
          allowCredentials: [
            { type: 'public-key', id: fromB64(id), transports: ['internal'] }
          ],
          userVerification: 'required',
          timeout: 60000
        } });
        if (!a) return false;
        // Flags byte: bit 2 = the user was verified (Face ID / Touch ID).
        var flags = new Uint8Array(a.response.authenticatorData)[32];
        return (flags & 4) === 4;
      } catch (e) { return false; }
    },
    forget: function () { localStorage.removeItem(KEY); }
  };
})();
