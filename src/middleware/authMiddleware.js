const jwt = require('jsonwebtoken');

// Verifies a token issued by user-service. No network call back to
// user-service is needed for the common case — same pattern used by
// restaurant-service and payment-service in the main repo.
function protect(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'No token provided' });
  }

  const token = header.split(' ')[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { id, email, role }
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
}

// Restricts a route to only delivery_agent role — same idea as
// restaurant_owner-only routes elsewhere in the system.
function requireDeliveryAgent(req, res, next) {
  if (req.user?.role !== 'delivery_agent') {
    return res.status(403).json({ success: false, message: 'Delivery agent access only' });
  }
  next();
}

module.exports = { protect, requireDeliveryAgent };
