-- Same as in 0262.sql, but it only runs when a unit was changed or a needed conversion is missing.
-- Resolving the conversions takes seconds and nothing else of a product has an influence on them.
-- The number is far away from the ones of Grocy, so that none of those is skipped.

DROP TRIGGER products_UPD;
CREATE TRIGGER products_UPD AFTER UPDATE ON products WHEN
	NEW.qu_id_stock IS NOT OLD.qu_id_stock
	OR NEW.qu_id_purchase IS NOT OLD.qu_id_purchase
	OR NEW.qu_id_consume IS NOT OLD.qu_id_consume
	OR NEW.qu_id_price IS NOT OLD.qu_id_price
	OR (NEW.qu_id_stock != NEW.qu_id_purchase AND NOT EXISTS(SELECT 1 FROM cache__quantity_unit_conversions_resolved WHERE product_id = NEW.id AND from_qu_id = NEW.qu_id_stock AND to_qu_id = NEW.qu_id_purchase))
	OR (NEW.qu_id_stock != NEW.qu_id_consume AND NOT EXISTS(SELECT 1 FROM cache__quantity_unit_conversions_resolved WHERE product_id = NEW.id AND from_qu_id = NEW.qu_id_stock AND to_qu_id = NEW.qu_id_consume))
	OR (NEW.qu_id_stock != NEW.qu_id_price AND NOT EXISTS(SELECT 1 FROM cache__quantity_unit_conversions_resolved WHERE product_id = NEW.id AND from_qu_id = NEW.qu_id_stock AND to_qu_id = NEW.qu_id_price))
BEGIN
	-- Update quantity_unit_conversions_resolved cache
	DELETE FROM cache__quantity_unit_conversions_resolved
	WHERE product_id = NEW.id;

	INSERT INTO cache__quantity_unit_conversions_resolved
		(product_id, from_qu_id, from_qu_name, from_qu_name_plural, to_qu_id, to_qu_name, to_qu_name_plural, factor, path)
	SELECT product_id, from_qu_id, from_qu_name, from_qu_name_plural, to_qu_id, to_qu_name, to_qu_name_plural, factor, path
	FROM quantity_unit_conversions_resolved
	WHERE product_id = NEW.id;

	-- Create product specific 1:1 conversions when QU stock != QU purchase/consume/price
	-- and when no default QU conversion apply

	-- with qu_id_stock != qu_id_purchase
	INSERT INTO quantity_unit_conversions
		(from_qu_id, to_qu_id, factor, product_id)
	SELECT p.qu_id_purchase, p.qu_id_stock, 1, p.id
	FROM products p
	WHERE p.id = NEW.id
		AND p.qu_id_stock != qu_id_purchase
		AND NOT EXISTS(SELECT 1 FROM quantity_unit_conversions_resolved WHERE product_id = p.id AND from_qu_id = p.qu_id_stock AND to_qu_id = p.qu_id_purchase);

	-- with qu_id_stock != qu_id_consume
	INSERT INTO quantity_unit_conversions
		(from_qu_id, to_qu_id, factor, product_id)
	SELECT p.qu_id_consume, p.qu_id_stock, 1, p.id
	FROM products p
	WHERE p.id = NEW.id
		AND p.qu_id_stock != qu_id_consume
		AND NOT EXISTS(SELECT 1 FROM quantity_unit_conversions_resolved WHERE product_id = p.id AND from_qu_id = p.qu_id_stock AND to_qu_id = p.qu_id_consume);

	-- with qu_id_stock != qu_id_price
	INSERT INTO quantity_unit_conversions
		(from_qu_id, to_qu_id, factor, product_id)
	SELECT p.qu_id_price, p.qu_id_stock, 1, p.id
	FROM products p
	WHERE p.id = NEW.id
		AND p.qu_id_stock != qu_id_price
		AND NOT EXISTS(SELECT 1 FROM quantity_unit_conversions_resolved WHERE product_id = p.id AND from_qu_id = p.qu_id_stock AND to_qu_id = p.qu_id_price);
END;

-- Saving a product also happened to refresh outdated conversions, so start with correct ones
DELETE FROM cache__quantity_unit_conversions_resolved;
INSERT INTO cache__quantity_unit_conversions_resolved
	(product_id, from_qu_id, from_qu_name, from_qu_name_plural, to_qu_id, to_qu_name, to_qu_name_plural, factor, path)
SELECT product_id, from_qu_id, from_qu_name, from_qu_name_plural, to_qu_id, to_qu_name, to_qu_name_plural, factor, path
FROM quantity_unit_conversions_resolved;
