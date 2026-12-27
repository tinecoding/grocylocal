-- Products that can be used instead of the one of a recipe ingredient.
-- "factor" is the amount for one unit of the original, both in their stock unit.

CREATE TABLE recipes_pos_alternatives (
	id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT UNIQUE,
	recipe_pos_id INTEGER NOT NULL,
	product_id INTEGER NOT NULL,
	factor REAL NOT NULL DEFAULT 1 CHECK(factor > 0),
	row_created_timestamp DATETIME DEFAULT (datetime('now', 'localtime')),

	UNIQUE(recipe_pos_id, product_id)
);

CREATE TRIGGER recipes_pos_alternatives_recipes_pos_DEL AFTER DELETE ON recipes_pos
BEGIN
	DELETE FROM recipes_pos_alternatives
	WHERE recipe_pos_id = OLD.id;
END;

CREATE TRIGGER recipes_pos_alternatives_products_DEL AFTER DELETE ON products
BEGIN
	DELETE FROM recipes_pos_alternatives
	WHERE product_id = OLD.id;
END;
