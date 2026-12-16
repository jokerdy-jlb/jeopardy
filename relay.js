// Servers used to connect players to the host.
//
// STUN (below) only helps two computers find each other. That is enough on most home networks.
// If one friend can't connect (strict school, work or mobile networks), a TURN relay is needed.
// The free ones that ship with PeerJS no longer exist, so sign up for one yourself
// (search "free TURN server") and add it to the list like this:
//
//   { urls: 'turn:example.relay.host:3478', username: 'your-user', credential: 'your-password' },
//
// Anything in this file is public once the website is published.
window.JP_ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];
