/**
 * COD Order Form - Shopify App
 * Single file version for easy Railway deployment
 */

import express from 'express';
import crypto from 'crypto';

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================
// CONFIGURATION
// ============================================
const CONFIG = {
  shopDomain: process.env.SHOPIFY_SHOP_DOMAIN,
  accessToken: process.env.SHOPIFY_ACCESS_TOKEN,
  apiVersion: '2024-01'
};

// ============================================
// MIDDLEWARE
// ============================================

// CORS - Allow requests from Shopify stores
app.use((req, res, next) => {
  const origin = req.headers.origin || '';
  if (!origin || origin.includes('.myshopify.com') || origin.includes('localhost')) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, X-Shopify-Shop-Domain');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

app.use(express.json());

// ============================================
// SHOPIFY API HELPER
// ============================================
async function shopifyGraphQL(query, variables = {}) {
  const response = await fetch(
    `https://${CONFIG.shopDomain}/admin/api/${CONFIG.apiVersion}/graphql.json`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': CONFIG.accessToken
      },
      body: JSON.stringify({ query, variables })
    }
  );
  const data = await response.json();
  if (data.errors) {
    console.error('Shopify API Error:', data.errors);
    throw new Error(data.errors[0]?.message || 'Shopify API Error');
  }
  return data.data;
}

// ============================================
// ROUTES
// ============================================

// Health check
app.get('/', (req, res) => {
  res.json({ 
    status: 'ok', 
    app: 'COD Order Form',
    shop: CONFIG.shopDomain,
    timestamp: new Date().toISOString()
  });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Get product by handle
app.get('/api/product/:handle', async (req, res) => {
  try {
    const { handle } = req.params;
    
    const query = `
      query getProduct($handle: String!) {
        productByHandle(handle: $handle) {
          id
          title
          handle
          featuredImage { url }
          variants(first: 10) {
            edges {
              node {
                id
                title
                price { amount currencyCode }
                availableForSale
              }
            }
          }
        }
      }
    `;
    
    const data = await shopifyGraphQL(query, { handle });
    
    if (!data.productByHandle) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    
    res.json({ success: true, product: data.productByHandle });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Create COD Order
app.post('/api/order', async (req, res) => {
  try {
    const { customer, lineItems, shippingAddress } = req.body;
    
    // Validate required fields
    if (!customer?.firstName || !customer?.phone || !shippingAddress?.address1) {
      return res.status(400).json({ 
        success: false, 
        error: 'Nombre, teléfono y dirección son obligatorios' 
      });
    }
    
    if (!lineItems || lineItems.length === 0) {
      return res.status(400).json({ 
        success: false, 
        error: 'No hay productos en el pedido' 
      });
    }

    // Create Draft Order
    const query = `
      mutation draftOrderCreate($input: DraftOrderInput!) {
        draftOrderCreate(input: $input) {
          draftOrder {
            id
            name
            totalPriceSet { shopMoney { amount currencyCode } }
          }
          userErrors { field message }
        }
      }
    `;
    
    const input = {
      lineItems: lineItems.map(item => ({
        variantId: item.variantId,
        quantity: item.quantity || 1
      })),
      shippingAddress: {
        firstName: customer.firstName,
        lastName: customer.lastName || '',
        address1: shippingAddress.address1,
        address2: shippingAddress.address2 || '',
        city: shippingAddress.city || '',
        province: shippingAddress.province || '',
        country: shippingAddress.country || 'MA',
        zip: shippingAddress.zip || '',
        phone: customer.phone
      },
      billingAddress: {
        firstName: customer.firstName,
        lastName: customer.lastName || '',
        address1: shippingAddress.address1,
        city: shippingAddress.city || '',
        country: shippingAddress.country || 'MA',
        phone: customer.phone
      },
      note: `[PAGO CONTRA REEMBOLSO / COD]\nTeléfono: ${customer.phone}`,
      tags: ['COD', 'Pago Contra Reembolso'],
      shippingLine: {
        title: 'Envío COD',
        price: 0
      }
    };
    
    if (customer.email) {
      input.email = customer.email;
    }

    const data = await shopifyGraphQL(query, { input });
    
    if (data.draftOrderCreate.userErrors?.length > 0) {
      throw new Error(data.draftOrderCreate.userErrors[0].message);
    }
    
    const draftOrder = data.draftOrderCreate.draftOrder;
    
    console.log(`✅ COD Order created: ${draftOrder.name}`);
    
    res.json({
      success: true,
      order: {
        id: draftOrder.id,
        name: draftOrder.name,
        total: draftOrder.totalPriceSet.shopMoney.amount,
        currency: draftOrder.totalPriceSet.shopMoney.currencyCode
      },
      message: '¡Pedido recibido! Te contactaremos pronto.'
    });
    
  } catch (error) {
    console.error('Order Error:', error);
    res.status(500).json({ 
      success: false, 
      error: 'Error al crear el pedido. Inténtalo de nuevo.' 
    });
  }
});

// ============================================
// START SERVER
// ============================================
app.listen(PORT, () => {
  console.log(`🚀 COD Order App running on port ${PORT}`);
  console.log(`📦 Shop: ${CONFIG.shopDomain}`);
});
