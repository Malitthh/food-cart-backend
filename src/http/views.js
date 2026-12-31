// What leaves the server. Fields are listed one by one, so a new secret field stays inside by default.

export const userView = (user) => ({
  id: String(user._id),
  name: user.name,
  email: user.email,
  role: user.role,
  phone: user.phone,
  address: user.address,
  active: user.active,
  createdAt: user.createdAt.toISOString(),
});

export const productView = (product) => ({
  id: String(product._id),
  name: product.name,
  description: product.description,
  category: product.category,
  unit: product.unit,
  priceCents: product.priceCents,
  stock: product.stock,
  image: product.image,
  status: product.status,
  supplier: product.supplier,
  rating: {
    average: product.ratingCount > 0 ? Number((product.ratingSum / product.ratingCount).toFixed(1)) : null,
    count: product.ratingCount,
  },
});

/** For the owner and staff only: the shop must not show cost prices. */
export const productInsideView = (product) => ({
  ...productView(product),
  costCents: product.costCents,
  lowStockAt: product.lowStockAt,
  sold: product.sold,
  rejectionReason: product.rejectionReason,
});

export const lineView = (line) => ({
  productId: String(line.productId),
  name: line.name,
  unit: line.unit,
  image: line.image,
  priceCents: line.priceCents,
  quantity: line.quantity,
  lineCents: line.lineCents,
});

export const orderView = (order) => ({
  id: String(order._id),
  number: order.number,
  customer: { id: String(order.customer.id), name: order.customer.name, email: order.customer.email },
  items: order.items.map(lineView),
  goodsCents: order.goodsCents,
  deliveryCents: order.deliveryCents,
  totalCents: order.totalCents,
  address: order.address,
  delivery: order.delivery,
  status: order.status,
  vehicle: order.vehicle && { id: String(order.vehicle.id), plate: order.vehicle.plate },
  history: order.history.map(({ status, at, by }) => ({
    status,
    at: at.toISOString(),
    by: { name: by.name, role: by.role },
  })),
  createdAt: order.createdAt.toISOString(),
});

export const reviewView = (review) => ({
  id: String(review._id),
  stars: review.stars,
  text: review.text,
  author: review.author,
  at: review.at.toISOString(),
});

export const ownReviewView = ({ allowed, review }) => ({ allowed, review: review && reviewView(review) });

export const quoteView = (quote) => ({ ...quote, items: quote.items.map(lineView) });

export const vehicleView = (vehicle) => ({
  id: String(vehicle._id),
  plate: vehicle.plate,
  make: vehicle.make,
  model: vehicle.model,
  type: vehicle.type,
  status: vehicle.status,
});
