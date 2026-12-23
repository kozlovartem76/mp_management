INSERT INTO stores (marketplace, name) VALUES
  ('wb', 'Демо · Север'), ('ozon', 'Демо · Юг');
INSERT INTO products (store_id, sku, name) VALUES
  (1, 'CUP-01', 'Термокружка 450 мл'),
  (1, 'BAG-02', 'Сумка для ланча'),
  (2, 'CUP-01', 'Термокружка 450 мл'),
  (2, 'BOX-03', 'Ланч-бокс');

-- Fixed seven-day fixture, including a day with ad spend but no sales.
INSERT INTO daily_metrics
  (product_id, day, units_sold, revenue_kopecks, ad_spend_kopecks, stock_units)
SELECT id, DATE '2026-01-01' + i - 1, sold[i], sold[i] * price, ads[i],
       initial_stock - (sum(sold[i]) OVER (PARTITION BY id ORDER BY i))::integer
FROM (VALUES
  (1, 120000, 30, ARRAY[3,4,3,5,4,6,5], ARRAY[20000,21000,23000,25000,32000,35000,32000]),
  (2,  80000, 50, ARRAY[2,0,2,1,1,2,1], ARRAY[14000,12000,15000,11000,15000,10000,11000]),
  (3, 125000, 48, ARRAY[5,3,1,1,3,2,3], ARRAY[32000,30000,20000,21000,25000,22000,18000]),
  (4,  65000, 60, ARRAY[3,4,3,1,2,4,4], ARRAY[0,0,0,0,0,0,0])
) AS fixture(id, price, initial_stock, sold, ads)
CROSS JOIN generate_series(1, 7) AS days(i);
