-- Учебные финансовые данные на тот же период, что и продажи в daily_metrics.
-- Продажи и реклама здесь не дублируются: отчёты берут их из daily_metrics.
-- Начисления считаются из учебных продаж, поэтому ДДС сходится с удержаниями ОПиУ
-- по построению, а не по совпадению чисел.

INSERT INTO finance_reports_settings
  (id, usn_percent, vat_percent, acquiring_percent, payout_lag_days)
VALUES (1, 6.00, 5.00, 1.50, 14);

-- Деньги на счетах до первой выплаты маркетплейса: 150 000 ₽.
INSERT INTO finance_reports_opening_balance (id, day, amount_kopecks)
VALUES (1, DATE '2026-01-01', 15000000);

-- Сумка для ланча (product_id = 2) намеренно убыточна после рекламы и возврата:
-- без такого товара отчёт по артикулам нечего показывать.
INSERT INTO finance_reports_product_costs
  (product_id, cost_kopecks, logistics_kopecks, commission_percent)
VALUES
  (1, 42000, 7000, 17.00),
  (2, 43000, 6000, 20.00),
  (3, 42000, 8500, 19.00),
  (4, 30000, 5500, 22.00);

-- Удержания маркетплейса по дням и товарам. Округляем каждый день отдельно:
-- процент от итога за период разошёлся бы с суммой дневных строк.
INSERT INTO finance_reports_accruals (store_id, product_id, item_code, day, amount_kopecks)
SELECT products.store_id, metric.product_id, charge.item_code, metric.day, charge.amount
FROM daily_metrics AS metric
JOIN products ON products.id = metric.product_id
JOIN finance_reports_product_costs AS cost ON cost.product_id = metric.product_id
CROSS JOIN finance_reports_settings AS config
CROSS JOIN LATERAL (VALUES
  ('mp_commission', round(metric.revenue_kopecks * cost.commission_percent / 100)::bigint),
  ('mp_logistics', (metric.units_sold * cost.logistics_kopecks)::bigint),
  ('acquiring', round(metric.revenue_kopecks * config.acquiring_percent / 100)::bigint)
) AS charge(item_code, amount)
WHERE charge.amount > 0;

-- Хранение: фиксированная плата за день на каждый магазин.
INSERT INTO finance_reports_accruals (store_id, item_code, day, amount_kopecks)
SELECT stores.id, 'mp_storage', period.day,
  CASE stores.id WHEN 1 THEN 15000 ELSE 12000 END
FROM stores
CROSS JOIN (SELECT DISTINCT day FROM daily_metrics) AS period;

-- Налоги: по ставкам из настроек, от выручки за день. Упрощение демо-версии —
-- на УСН «доходы минус расходы» база другая, а НДС до порога выручки нулевой.
INSERT INTO finance_reports_accruals (store_id, item_code, day, amount_kopecks)
SELECT revenue.store_id, tax.item_code, revenue.day, tax.amount
FROM (
  SELECT products.store_id, metric.day, sum(metric.revenue_kopecks)::bigint AS total
  FROM daily_metrics AS metric
  JOIN products ON products.id = metric.product_id
  GROUP BY products.store_id, metric.day
) AS revenue
CROSS JOIN finance_reports_settings AS config
CROSS JOIN LATERAL (VALUES
  ('tax_usn', round(revenue.total * config.usn_percent / 100)::bigint),
  ('tax_vat', round(revenue.total * config.vat_percent / 100)::bigint)
) AS tax(item_code, amount)
WHERE tax.amount > 0;

-- Разовые удержания и возврат.
INSERT INTO finance_reports_accruals (store_id, product_id, item_code, day, amount_kopecks, note)
VALUES
  (1, NULL, 'mp_acceptance', DATE '2026-01-02', 120000, 'Поставка на склад маркетплейса'),
  (2, NULL, 'mp_acceptance', DATE '2026-01-05',  90000, 'Поставка на склад маркетплейса'),
  (1, NULL, 'mp_penalties',  DATE '2026-01-06',  50000, 'Нарушение правил маркировки'),
  (2, NULL, 'mp_other',      DATE '2026-01-04',  23000, 'Платная утилизация возврата'),
  (1, 2,    'returns',       DATE '2026-01-06',  80000, 'Возврат одной сумки для ланча');

-- Постоянные расходы начисляем равномерно по дням, а платим одной суммой за месяц
-- (ниже в движении денег). Это и есть главная разница между ОПиУ и ДДС.
-- правка плана: в плане было «одной суммой в начале месяца» — тогда недельный отчёт
-- показывал бы месячную аренду и прибыль выглядела бы ложно отрицательной.
INSERT INTO finance_reports_accruals (store_id, item_code, day, amount_kopecks)
SELECT NULL, charge.item_code, period.day, charge.amount
FROM (SELECT DISTINCT day FROM daily_metrics) AS period
CROSS JOIN (VALUES
  ('rent', 50000::bigint),
  ('payroll', 60000::bigint),
  ('services', 10000::bigint)
) AS charge(item_code, amount);

-- Маркетплейс платит нетто: выручка за вычетом удержаний, эквайринга и возвратов,
-- с задержкой payout_lag_days. Поэтому часть поступлений падает на вторую половину
-- января. В расходах ДДС эти удержания не повторяются — иначе двойной счёт.
WITH gross AS (
  SELECT products.store_id, metric.day, sum(metric.revenue_kopecks)::bigint AS revenue
  FROM daily_metrics AS metric
  JOIN products ON products.id = metric.product_id
  GROUP BY products.store_id, metric.day
), held AS (
  SELECT accrual.store_id, accrual.day, sum(accrual.amount_kopecks)::bigint AS amount
  FROM finance_reports_accruals AS accrual
  JOIN finance_reports_items AS item ON item.code = accrual.item_code
  WHERE item.group_code = 'mp' OR accrual.item_code IN ('acquiring', 'returns')
  GROUP BY accrual.store_id, accrual.day
)
INSERT INTO finance_reports_cashflows
  (store_id, item_code, day, direction, activity, amount_kopecks, note)
SELECT gross.store_id, 'mp_payout', gross.day + config.payout_lag_days, 'in', 'operating',
  gross.revenue - coalesce(held.amount, 0),
  'Выплата за продажи ' || to_char(gross.day, 'DD.MM.YYYY')
FROM gross
CROSS JOIN finance_reports_settings AS config
LEFT JOIN held ON held.store_id = gross.store_id AND held.day = gross.day
WHERE gross.revenue - coalesce(held.amount, 0) > 0;

-- Остальные платежи. Даты не совпадают с датами начислений — так и задумано.
INSERT INTO finance_reports_cashflows
  (store_id, item_code, day, direction, activity, amount_kopecks, note)
VALUES
  (1,    'ads_payment',      DATE '2026-01-01', 'out', 'operating',  250000, 'Пополнение рекламного счёта'),
  (2,    'ads_payment',      DATE '2026-01-02', 'out', 'operating',  200000, 'Пополнение рекламного счёта'),
  (1,    'ads_payment',      DATE '2026-01-06', 'out', 'operating',  200000, 'Пополнение рекламного счёта'),
  (NULL, 'supplier_payment', DATE '2026-01-02', 'out', 'operating', 1500000, 'Доплата за прошлую партию'),
  (NULL, 'supplier_payment', DATE '2026-01-09', 'out', 'operating', 2800000, 'Предоплата партии термокружек'),
  (NULL, 'services',         DATE '2026-01-03', 'out', 'operating',  300000, 'Сервисы и подписки за месяц'),
  (NULL, 'rent',             DATE '2026-01-05', 'out', 'operating', 1500000, 'Аренда склада за месяц'),
  (NULL, 'payroll',          DATE '2026-01-10', 'out', 'operating', 1800000, 'Зарплата за месяц'),
  (NULL, 'loan_in',          DATE '2026-01-12', 'in',  'financing', 5000000, 'Займ на закупку партии'),
  (NULL, 'owner_draw',       DATE '2026-01-15', 'out', 'financing', 1000000, 'Вывод прибыли собственнику'),
  (NULL, 'tax_usn',          DATE '2026-01-25', 'out', 'operating',  400000, 'Авансовый платёж по УСН'),
  (NULL, 'tax_vat',          DATE '2026-01-28', 'out', 'operating',  350000, 'Платёж по НДС');
