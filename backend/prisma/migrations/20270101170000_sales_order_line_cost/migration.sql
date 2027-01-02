-- Store locked weighted-average cost snapshot on sales order lines so later
-- manufacturing cost changes never retroactively alter past order profit/loss.
ALTER TABLE "sales_order_lines"
  ADD COLUMN "unit_cost" DECIMAL(18,6),
  ADD COLUMN "cost_amount" DECIMAL(18,2);
