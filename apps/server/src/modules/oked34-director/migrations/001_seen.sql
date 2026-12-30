-- Отпечатки уже просмотренных сигналов утреннего директора.
-- Нужны, чтобы агент не повторял предупреждение, которое не изменилось.
CREATE TABLE oked34_director_seen (
  product_id integer NOT NULL REFERENCES products(id),
  signal text NOT NULL CHECK (signal IN ('stock', 'sales-drop', 'ad-no-sales')),
  fingerprint text NOT NULL CHECK (length(fingerprint) BETWEEN 1 AND 500),
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, signal)
);
