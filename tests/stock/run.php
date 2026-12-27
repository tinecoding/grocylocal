<?php

// Run with: php tests/stock/run.php
// Uses a new database in the temporary directory

use Grocy\Services\DatabaseMigrationService;
use Grocy\Services\DatabaseService;
use Grocy\Services\StockService;

define('TEST_PATH', sys_get_temp_dir() . '/grocy-stock-' . bin2hex(random_bytes(6)));
define('GROCY_DATAPATH', TEST_PATH);
define('GROCY_USER_ID', 1);
putenv('GROCY_MODE=production');
mkdir(TEST_PATH, 0700, true);
register_shutdown_function(function ()
{
	array_map('unlink', array_filter(glob(TEST_PATH . '/*'), 'is_file'));
	@rmdir(TEST_PATH);
});

require_once __DIR__ . '/../../packages/autoload.php';
require_once __DIR__ . '/../../helpers/ConfigurationValidator.php';
require_once __DIR__ . '/../../config-dist.php';

$pdo = DatabaseService::GetInstance()->GetDbConnectionRaw();
DatabaseMigrationService::GetInstance()->MigrateDatabase();

$pdo->exec("INSERT INTO locations (id, name) VALUES (11, 'Test cellar'), (12, 'Test kitchen'), (13, 'Test fridge')");
$pdo->exec("INSERT INTO quantity_units (id, name) VALUES (21, 'Test pack')");
$pdo->exec("INSERT INTO products (id, name, location_id, qu_id_stock, qu_id_purchase, qu_id_consume, qu_id_price, default_best_before_days_after_open) VALUES (31, 'Milk', 11, 21, 21, 21, 21, 5)");

$stock = StockService::GetInstance();

// Each entry as location, amount, open and due date
function entries(): array
{
	$rows = DatabaseService::GetInstance()->GetDbConnectionRaw()->query('SELECT location_id, amount, open, best_before_date FROM stock ORDER BY location_id, open, amount')->fetchAll(PDO::FETCH_ASSOC);
	return array_map(fn($row) => [(int)$row['location_id'], (float)$row['amount'], (int)$row['open'], $row['best_before_date']], $rows);
}

function buy(float $amount): void
{
	DatabaseService::GetInstance()->GetDbConnectionRaw()->exec('DELETE FROM stock; DELETE FROM stock_log;');
	StockService::GetInstance()->AddProduct(31, $amount, '2999-01-01', StockService::TRANSACTION_TYPE_PURCHASE, date('Y-m-d'), 1, 11);
}

$tests = [
	'moving a part and undoing it' => function () use ($stock)
	{
		buy(12);
		$before = entries();
		$transaction = $stock->TransferProduct(31, 3, 11, 12);
		same([[11, 9.0, 0, '2999-01-01'], [12, 3.0, 0, '2999-01-01']], entries());
		$stock->UndoTransaction($transaction);
		same($before, entries());
	},
	'moving more to a place that already has some and undoing it' => function () use ($stock)
	{
		buy(12);
		$stock->TransferProduct(31, 1, 11, 12);
		$before = entries();
		$transaction = $stock->TransferProduct(31, 3, 11, 12);
		$stock->UndoTransaction($transaction);
		same($before, entries());
	},
	'moving everything and undoing it' => function () use ($stock)
	{
		buy(2);
		$before = entries();
		$transaction = $stock->TransferProduct(31, 2, 11, 12);
		$stock->UndoTransaction($transaction);
		same($before, entries());
	},
	'moving an opened pack and undoing it' => function () use ($stock)
	{
		buy(3);
		$stock->TransferProduct(31, 1, 11, 12);
		$stock->OpenProduct(31, 1, 12);
		$before = entries();
		$transaction = $stock->TransferProduct(31, 1, 12, 13);
		$stock->UndoTransaction($transaction);
		same($before, entries());
	},
	'opening one of two single packs at different places and undoing it' => function () use ($stock)
	{
		buy(2);
		$stock->TransferProduct(31, 1, 11, 12);
		$before = entries();
		$transaction = $stock->OpenProduct(31, 1, 12);
		$stock->UndoTransaction($transaction);
		same($before, entries());
	},
	'opening from the cellar, moving to the fridge and undoing both' => function () use ($stock)
	{
		buy(12);
		$stock->TransferProduct(31, 1, 11, 12);
		$stock->TransferProduct(31, 1, 11, 13);
		$sum = fn() => array_reduce(entries(), function ($sums, $entry)
		{
			$key = $entry[0] . ($entry[2] ? ' open' : '');
			$sums[$key] = ($sums[$key] ?? 0) + $entry[1];
			return $sums;
		}, []);
		$before = $sum();
		$opened = $stock->OpenProduct(31, 1, 11);
		$row = DatabaseService::GetInstance()->GetDbConnectionRaw()->query("SELECT stock_id FROM stock_log WHERE transaction_id = '$opened'")->fetch();
		$moved = $stock->TransferProduct(31, 1, 11, 13, $row['stock_id']);
		same(['11' => 9.0, '12' => 1.0, '13' => 1.0, '13 open' => 1.0], $sum());
		$stock->UndoTransaction($moved);
		$stock->UndoTransaction($opened);
		same($before, $sum());
	},
	'conversions are only resolved again when a unit changes' => function ()
	{
		$pdo = DatabaseService::GetInstance()->GetDbConnectionRaw();
		$count = fn() => (int)$pdo->query('SELECT COUNT(*) FROM cache__quantity_unit_conversions_resolved WHERE product_id = 31 AND path = \'marker\'')->fetchColumn();
		$mark = fn() => $pdo->exec("UPDATE cache__quantity_unit_conversions_resolved SET path = 'marker' WHERE product_id = 31");
		$pdo->exec("INSERT INTO quantity_units (id, name) VALUES (22, 'Test litre')");

		$mark();
		$pdo->exec("UPDATE products SET name = 'Milk 2', product_group_id = 1, location_id = 12, qu_id_stock = 21 WHERE id = 31");
		same(1, $count());

		$pdo->exec('UPDATE products SET qu_id_purchase = 22 WHERE id = 31');
		same(0, $count());
		$factor = fn() => $pdo->query('SELECT factor FROM cache__quantity_unit_conversions_resolved WHERE product_id = 31 AND from_qu_id = 22 AND to_qu_id = 21')->fetchColumn();
		same(1.0, (float)$factor());

		// A needed conversion that was deleted is added again, as before
		$pdo->exec('DELETE FROM quantity_unit_conversions WHERE product_id = 31');
		same(false, $factor());
		$pdo->exec("UPDATE products SET name = 'Milk' WHERE id = 31");
		same(1.0, (float)$factor());
	},
	'alternatives of an ingredient follow merged products and vanish with their ingredient' => function () use ($stock, $pdo)
	{
		$pdo->exec("INSERT INTO products (id, name, location_id, qu_id_stock, qu_id_purchase, qu_id_consume, qu_id_price) VALUES (51, 'Pork', 11, 21, 21, 21, 21), (52, 'Chicken', 11, 21, 21, 21, 21), (53, 'Chicken again', 11, 21, 21, 21, 21), (54, 'Tofu', 11, 21, 21, 21, 21)");
		$pdo->exec("INSERT INTO recipes (id, name) VALUES (61, 'Pan')");
		$pdo->exec("INSERT INTO recipes_pos (id, recipe_id, product_id, amount, qu_id) VALUES (71, 61, 51, 1, 21), (72, 61, 51, 1, 21)");
		$pdo->exec('INSERT INTO recipes_pos_alternatives (recipe_pos_id, product_id) VALUES (71, 53), (71, 54), (72, 52), (72, 53)');
		$rows = fn() => array_map('intval', $pdo->query('SELECT recipe_pos_id * 100 + product_id FROM recipes_pos_alternatives ORDER BY 1')->fetchAll(PDO::FETCH_COLUMN));

		$stock->MergeProducts(52, 53);
		same([7152, 7154, 7252], $rows());
		$pdo->exec('DELETE FROM products WHERE id = 54');
		same([7152, 7252], $rows());
		$pdo->exec('DELETE FROM recipes WHERE id = 61');
		same([], $rows());
	},
	'a pack that was consumed meanwhile cannot be moved back' => function () use ($stock)
	{
		buy(3);
		$transaction = $stock->TransferProduct(31, 2, 11, 12);
		$stock->ConsumeProduct(31, 1, false, StockService::TRANSACTION_TYPE_CONSUME, 'default', null, 12);
		$before = entries();
		try
		{
			$stock->UndoTransaction($transaction);
		}
		catch (\Exception $ex)
		{
			same($before, entries());
			return;
		}
		throw new \Exception('No error');
	}
];

function same($expected, $actual): void
{
	if ($expected != $actual)
	{
		throw new \Exception("\n  expected " . json_encode($expected) . "\n  actual   " . json_encode($actual));
	}
}

$failed = 0;
foreach ($tests as $name => $test)
{
	try
	{
		$test();
		echo "ok   $name\n";
	}
	catch (\Throwable $ex)
	{
		$failed++;
		echo "FAIL $name: " . $ex->getMessage() . "\n";
	}
}
echo count($tests) - $failed . '/' . count($tests) . "\n";
exit($failed > 0 ? 1 : 0);
