import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/favicon.ico", (_req, res) => {
  res.status(204).end();
});

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

app.get("/api/gms/tenants", async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, tenant_code, garage_name, phone_whatsapp, gstin
       FROM garage_tenants
       WHERE is_active = TRUE AND deleted_at IS NULL
       ORDER BY garage_name ASC`
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.get("/api/gms/lookups", async (req, res) => {
  const { tenantId, group } = req.query;
  if (!tenantId || !group) {
    return res.status(400).json({ message: "tenantId and group are required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT id, lookup_group, lookup_code, lookup_label, sort_order
       FROM master_lookups
       WHERE tenant_id = $1::uuid
         AND lookup_group = $2
         AND is_active = TRUE
         AND deleted_at IS NULL
       ORDER BY sort_order ASC, lookup_label ASC`,
      [tenantId, group]
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.get("/api/gms/clients", async (req, res) => {
  const { tenantId } = req.query;
  if (!tenantId) {
    return res.status(400).json({ message: "tenantId is required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT id, full_name, mobile_number, whatsapp_number, gstin, whatsapp_opt_in
       FROM clients
       WHERE tenant_id = $1::uuid AND is_active = TRUE AND deleted_at IS NULL
       ORDER BY full_name ASC`,
      [tenantId]
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post("/api/gms/clients", async (req, res) => {
  const {
    tenantId,
    fullName,
    mobileNumber,
    whatsappNumber,
    email,
    gstin,
    billingAddress,
    notes,
    createdBy
  } = req.body || {};

  if (!tenantId || !fullName || !mobileNumber || !whatsappNumber || !createdBy) {
    return res.status(400).json({
      message: "tenantId, fullName, mobileNumber, whatsappNumber, and createdBy are required"
    });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO clients (
         tenant_id, full_name, mobile_number, whatsapp_number, email, gstin,
         billing_address, whatsapp_opt_in, notes, created_by, updated_by
       )
       VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, TRUE, $8, $9, $9)
       RETURNING id, full_name, mobile_number, whatsapp_number, gstin`,
      [
        tenantId,
        fullName.trim(),
        mobileNumber.trim(),
        whatsappNumber.trim(),
        email ? email.trim() : null,
        gstin ? gstin.trim() : null,
        billingAddress ? billingAddress.trim() : null,
        notes ? notes.trim() : null,
        createdBy.trim()
      ]
    );
    res.status(201).json({ item: rows[0] });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

app.get("/api/gms/vehicles", async (req, res) => {
  const { tenantId } = req.query;
  if (!tenantId) {
    return res.status(400).json({ message: "tenantId is required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT v.id, v.client_id, v.registration_number, v.make_name, v.model_name,
              v.fuel_type, v.transmission_type, v.model_year, v.last_odometer_km,
              c.full_name AS client_name, c.whatsapp_number
       FROM vehicles v
       JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
       WHERE v.tenant_id = $1::uuid
         AND v.is_active = TRUE AND v.deleted_at IS NULL
         AND c.is_active = TRUE AND c.deleted_at IS NULL
       ORDER BY v.registration_number ASC`,
      [tenantId]
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post("/api/gms/vehicles", async (req, res) => {
  const {
    tenantId,
    clientId,
    registrationNumber,
    vinChassis,
    makeName,
    modelName,
    variantName,
    fuelType,
    transmissionType,
    modelYear,
    lastOdometerKm,
    createdBy
  } = req.body || {};

  if (!tenantId || !clientId || !registrationNumber || !makeName || !modelName || !fuelType || !createdBy) {
    return res.status(400).json({
      message: "tenantId, clientId, registrationNumber, makeName, modelName, fuelType, and createdBy are required"
    });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO vehicles (
         tenant_id, client_id, registration_number, vin_chassis, make_name,
         model_name, variant_name, fuel_type, transmission_type, model_year,
         last_odometer_km, created_by, updated_by
       )
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)
       RETURNING id, client_id, registration_number, make_name, model_name, fuel_type, last_odometer_km`,
      [
        tenantId,
        clientId,
        registrationNumber.trim().toUpperCase(),
        vinChassis ? vinChassis.trim() : null,
        makeName.trim(),
        modelName.trim(),
        variantName ? variantName.trim() : null,
        fuelType.trim(),
        transmissionType ? transmissionType.trim() : null,
        modelYear !== undefined && modelYear !== null && String(modelYear).trim() !== "" ? Number(modelYear) : null,
        Number(lastOdometerKm || 0),
        createdBy.trim()
      ]
    );
    res.status(201).json({ item: rows[0] });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

app.get("/api/gms/vehicles/:vehicleId/history", async (req, res) => {
  const { tenantId } = req.query;
  const { vehicleId } = req.params;
  if (!tenantId) {
    return res.status(400).json({ message: "tenantId is required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT id, job_card_number, stage_code, bay_or_mechanic, odometer_in_km,
              odometer_out_km, customer_complaints, work_summary, labor_amount, opened_at, closed_at
       FROM job_cards
       WHERE tenant_id = $1::uuid
         AND vehicle_id = $2::uuid
         AND is_active = TRUE AND deleted_at IS NULL
       ORDER BY opened_at DESC`,
      [tenantId, vehicleId]
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.get("/api/gms/job-cards", async (req, res) => {
  const { tenantId } = req.query;
  if (!tenantId) {
    return res.status(400).json({ message: "tenantId is required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT jc.id, jc.vehicle_id, jc.client_id, jc.job_card_number, jc.stage_code,
              jc.bay_or_mechanic, jc.odometer_in_km, jc.odometer_out_km,
              jc.customer_complaints, jc.work_summary, jc.labor_amount,
              jc.opened_at, jc.closed_at, v.registration_number, c.full_name AS client_name
       FROM job_cards jc
       JOIN vehicles v ON v.id = jc.vehicle_id AND v.tenant_id = jc.tenant_id
       JOIN clients c ON c.id = jc.client_id AND c.tenant_id = jc.tenant_id
       WHERE jc.tenant_id = $1::uuid
         AND jc.is_active = TRUE AND jc.deleted_at IS NULL
       ORDER BY jc.opened_at DESC`,
      [tenantId]
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.get("/api/gms/job-cards/:jobCardId/items", async (req, res) => {
  const { tenantId } = req.query;
  const { jobCardId } = req.params;
  if (!tenantId) {
    return res.status(400).json({ message: "tenantId is required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT jci.id, jci.job_card_id, jci.part_id, jci.serial_id, jci.item_type,
              jci.description, jci.quantity, jci.unit_rate, jci.tax_rate_percent, jci.line_total,
              psb.serial_number, psb.serial_status
       FROM job_card_items jci
       LEFT JOIN part_serial_barcodes psb ON psb.id = jci.serial_id AND psb.tenant_id = jci.tenant_id
       WHERE jci.job_card_id = $1::uuid
         AND jci.tenant_id = $2::uuid
         AND jci.is_active = TRUE AND jci.deleted_at IS NULL
       ORDER BY jci.created_at ASC`,
      [jobCardId, tenantId]
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post("/api/gms/job-cards", async (req, res) => {
  const {
    tenantId,
    vehicleId,
    jobCardNumber,
    stageCode,
    bayOrMechanic,
    odometerInKm,
    customerComplaints,
    laborAmount,
    createdBy
  } = req.body || {};

  if (!tenantId || !vehicleId || !jobCardNumber || !stageCode || odometerInKm === undefined || !createdBy) {
    return res.status(400).json({
      message: "tenantId, vehicleId, jobCardNumber, stageCode, odometerInKm, and createdBy are required"
    });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const vehRes = await client.query(
      `SELECT id, client_id
       FROM vehicles
       WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL`,
      [vehicleId, tenantId]
    );

    if (vehRes.rowCount === 0) {
      throw new Error("Vehicle not found for this tenant");
    }

    const clientId = vehRes.rows[0].client_id;
    const odoVal = Number(odometerInKm);

    const { rows } = await client.query(
      `INSERT INTO job_cards (
         tenant_id, client_id, vehicle_id, job_card_number, stage_code,
         bay_or_mechanic, odometer_in_km, customer_complaints, labor_amount,
         created_by, updated_by
       )
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $10)
       RETURNING id, job_card_number, stage_code, odometer_in_km`,
      [
        tenantId,
        clientId,
        vehicleId,
        jobCardNumber.trim().toUpperCase(),
        stageCode.trim(),
        bayOrMechanic ? bayOrMechanic.trim() : null,
        odoVal,
        customerComplaints ? customerComplaints.trim() : null,
        Number(laborAmount || 0),
        createdBy.trim()
      ]
    );

    await client.query(
      `UPDATE vehicles
       SET last_odometer_km = GREATEST(last_odometer_km, $3),
           updated_by = $4,
           updated_at = NOW()
       WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL`,
      [vehicleId, tenantId, odoVal, createdBy.trim()]
    );

    await client.query("COMMIT");
    res.status(201).json({ item: rows[0] });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

app.patch("/api/gms/job-cards/:jobCardId", async (req, res) => {
  const { jobCardId } = req.params;
  const {
    tenantId,
    stageCode,
    odometerOutKm,
    workSummary,
    laborAmount,
    markClosed,
    updatedBy
  } = req.body || {};

  if (!tenantId || !stageCode || !updatedBy) {
    return res.status(400).json({
      message: "tenantId, stageCode, and updatedBy are required"
    });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const odoOut =
      odometerOutKm !== undefined && odometerOutKm !== null && String(odometerOutKm).trim() !== ""
        ? Number(odometerOutKm)
        : null;

    const jobRes = await client.query(
      `UPDATE job_cards
       SET stage_code = $3,
           odometer_out_km = COALESCE($4, odometer_out_km),
           work_summary = COALESCE($5, work_summary),
           labor_amount = COALESCE($6, labor_amount),
           closed_at = CASE WHEN $7::boolean THEN COALESCE(closed_at, NOW()) ELSE closed_at END,
           updated_by = $8,
           updated_at = NOW()
       WHERE id = $1::uuid
         AND tenant_id = $2::uuid
         AND is_active = TRUE AND deleted_at IS NULL
       RETURNING id, vehicle_id, job_card_number, stage_code, odometer_out_km, work_summary, labor_amount, closed_at`,
      [
        jobCardId,
        tenantId,
        stageCode.trim(),
        odoOut,
        workSummary !== undefined ? String(workSummary).trim() : null,
        laborAmount !== undefined && laborAmount !== null && String(laborAmount).trim() !== ""
          ? Number(laborAmount)
          : null,
        Boolean(markClosed),
        updatedBy.trim()
      ]
    );

    if (jobRes.rowCount === 0) {
      throw new Error("Job card not found for this tenant");
    }

    const updatedJob = jobRes.rows[0];
    if (odoOut !== null && odoOut >= 0) {
      await client.query(
        `UPDATE vehicles
         SET last_odometer_km = GREATEST(last_odometer_km, $3),
             updated_by = $4,
             updated_at = NOW()
         WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL`,
        [updatedJob.vehicle_id, tenantId, odoOut, updatedBy.trim()]
      );
    }

    await client.query("COMMIT");
    res.json({ item: updatedJob });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

app.get("/api/gms/parts", async (req, res) => {
  const { tenantId } = req.query;
  if (!tenantId) {
    return res.status(400).json({ message: "tenantId is required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT id, part_code, part_name, category_name, unit_price, tax_rate_percent, stock_on_hand, reorder_level
       FROM spare_parts
       WHERE tenant_id = $1::uuid AND is_active = TRUE AND deleted_at IS NULL
       ORDER BY part_name ASC`,
      [tenantId]
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post("/api/gms/parts", async (req, res) => {
  const {
    tenantId,
    partCode,
    partName,
    categoryName,
    unitPrice,
    taxRatePercent,
    reorderLevel,
    createdBy
  } = req.body || {};

  if (!tenantId || !partCode || !partName || !categoryName || unitPrice === undefined || !createdBy) {
    return res.status(400).json({
      message: "tenantId, partCode, partName, categoryName, unitPrice, and createdBy are required"
    });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO spare_parts (
         tenant_id, part_code, part_name, category_name, unit_price,
         tax_rate_percent, stock_on_hand, reorder_level, created_by, updated_by
       )
       VALUES ($1::uuid, $2, $3, $4, $5, $6, 0, $7, $8, $8)
       RETURNING id, part_code, part_name, category_name, unit_price, tax_rate_percent, stock_on_hand, reorder_level`,
      [
        tenantId,
        partCode.trim().toUpperCase(),
        partName.trim(),
        categoryName.trim(),
        Number(unitPrice),
        Number(taxRatePercent || 0),
        Number(reorderLevel || 0),
        createdBy.trim()
      ]
    );
    res.status(201).json({ item: rows[0] });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

app.post("/api/gms/serials/inward", async (req, res) => {
  const {
    tenantId,
    partId,
    serialNumber,
    barcodeSymbology,
    warrantyMonths,
    createdBy
  } = req.body || {};

  if (!tenantId || !partId || !serialNumber || !createdBy) {
    return res.status(400).json({
      message: "tenantId, partId, serialNumber, and createdBy are required"
    });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const partCheck = await client.query(
      `SELECT id, part_name
       FROM spare_parts
       WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL`,
      [partId, tenantId]
    );

    if (partCheck.rowCount === 0) {
      throw new Error("Spare part not found for this tenant");
    }

    const serialInsert = await client.query(
      `INSERT INTO part_serial_barcodes (
         tenant_id, part_id, job_card_id, serial_number, barcode_symbology,
         serial_status, warranty_months, created_by, updated_by
       )
       VALUES ($1::uuid, $2::uuid, NULL, $3, $4, 'IN_STOCK', $5, $6, $6)
       RETURNING id, serial_number, serial_status, warranty_months`,
      [
        tenantId,
        partId,
        serialNumber.trim(),
        barcodeSymbology ? barcodeSymbology.trim() : null,
        Number(warrantyMonths || 0),
        createdBy.trim()
      ]
    );

    const stockUpdate = await client.query(
      `UPDATE spare_parts
       SET stock_on_hand = stock_on_hand + 1,
           updated_by = $3,
           updated_at = NOW()
       WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
       RETURNING stock_on_hand`,
      [partId, tenantId, createdBy.trim()]
    );

    await client.query("COMMIT");
    res.status(201).json({
      item: serialInsert.rows[0],
      stockOnHand: stockUpdate.rows[0]?.stock_on_hand ?? null
    });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

app.get("/api/gms/serials/lookup", async (req, res) => {
  const { tenantId, serialNumber } = req.query;
  if (!tenantId || !serialNumber) {
    return res.status(400).json({ message: "tenantId and serialNumber are required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT s.id AS serial_id, s.serial_number, s.serial_status, s.warranty_months,
              p.id AS part_id, p.part_code, p.part_name, p.unit_price, p.tax_rate_percent, p.stock_on_hand
       FROM part_serial_barcodes s
       JOIN spare_parts p ON p.id = s.part_id AND p.tenant_id = s.tenant_id
       WHERE s.tenant_id = $1::uuid
         AND s.serial_number = $2
         AND s.is_active = TRUE AND s.deleted_at IS NULL
         AND p.is_active = TRUE AND p.deleted_at IS NULL`,
      [tenantId, serialNumber]
    );
    res.json({ item: rows[0] || null });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post("/api/gms/serials/issue", async (req, res) => {
  const { tenantId, jobCardId, serialNumber, createdBy } = req.body || {};
  if (!tenantId || !jobCardId || !serialNumber || !createdBy) {
    return res.status(400).json({ message: "tenantId, jobCardId, serialNumber, and createdBy are required" });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const serialRes = await client.query(
      `UPDATE part_serial_barcodes
       SET serial_status = 'ISSUED',
           job_card_id = $2::uuid,
           updated_by = $3,
           updated_at = NOW()
       WHERE tenant_id = $1::uuid
         AND serial_number = $4
         AND serial_status = 'IN_STOCK'
         AND is_active = TRUE AND deleted_at IS NULL
       RETURNING id, part_id, serial_number`,
      [tenantId, jobCardId, createdBy.trim(), serialNumber.trim()]
    );

    if (serialRes.rowCount === 0) {
      throw new Error("Serial barcode not found in stock or already issued");
    }

    const { id: serialId, part_id: partId, serial_number: serialNo } = serialRes.rows[0];

    const partRes = await client.query(
      `UPDATE spare_parts
       SET stock_on_hand = stock_on_hand - 1,
           updated_by = $2,
           updated_at = NOW()
       WHERE tenant_id = $1::uuid
         AND id = $3::uuid
         AND stock_on_hand >= 1
         AND is_active = TRUE AND deleted_at IS NULL
       RETURNING id, part_name, unit_price, tax_rate_percent`,
      [tenantId, createdBy.trim(), partId]
    );

    if (partRes.rowCount === 0) {
      throw new Error("Insufficient spare part stock on hand");
    }

    const part = partRes.rows[0];
    const lineTotal = Number((Number(part.unit_price) * (1 + Number(part.tax_rate_percent) / 100)).toFixed(2));

    await client.query(
      `INSERT INTO job_card_items (
         tenant_id, job_card_id, part_id, serial_id, item_type,
         description, quantity, unit_rate, tax_rate_percent, line_total,
         created_by, updated_by
       )
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'PART', $5, 1, $6, $7, $8, $9, $9)`,
      [
        tenantId,
        jobCardId,
        partId,
        serialId,
        `${part.part_name} [${serialNo}]`,
        part.unit_price,
        part.tax_rate_percent,
        lineTotal,
        createdBy.trim()
      ]
    );

    await client.query("COMMIT");
    res.status(201).json({ status: "ISSUED", serialNumber: serialNo, lineTotal });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

app.post("/api/gms/serials/disposition", async (req, res) => {
  const { tenantId, serialNumber, disposition, updatedBy } = req.body || {};
  const actionKind = String(disposition || "").trim().toUpperCase();

  if (!tenantId || !serialNumber || !updatedBy || (actionKind !== "RETURN" && actionKind !== "SCRAPPED")) {
    return res.status(400).json({
      message: "tenantId, serialNumber, updatedBy, and disposition (RETURN or SCRAPPED) are required"
    });
  }

  const nextSerialStatus = actionKind === "RETURN" ? "RETURNED" : "SCRAPPED";
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const serialRes = await client.query(
      `UPDATE part_serial_barcodes
       SET serial_status = $3,
           updated_by = $4,
           updated_at = NOW()
       WHERE tenant_id = $1::uuid
         AND serial_number = $2
         AND serial_status = 'ISSUED'
         AND is_active = TRUE AND deleted_at IS NULL
       RETURNING id, part_id, job_card_id, serial_number, serial_status`,
      [tenantId, serialNumber.trim(), nextSerialStatus, updatedBy.trim()]
    );

    if (serialRes.rowCount === 0) {
      throw new Error("Serial barcode must currently be ISSUED and active to return or scrap");
    }

    const serialRow = serialRes.rows[0];

    await client.query(
      `UPDATE job_card_items
       SET is_active = FALSE,
           deleted_at = NOW(),
           updated_by = $3,
           updated_at = NOW()
       WHERE tenant_id = $1::uuid
         AND serial_id = $2::uuid
         AND is_active = TRUE AND deleted_at IS NULL`,
      [tenantId, serialRow.id, updatedBy.trim()]
    );

    let stockOnHand = null;
    if (actionKind === "RETURN") {
      const partRes = await client.query(
        `UPDATE spare_parts
         SET stock_on_hand = stock_on_hand + 1,
             updated_by = $3,
             updated_at = NOW()
         WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
         RETURNING stock_on_hand`,
        [serialRow.part_id, tenantId, updatedBy.trim()]
      );
      stockOnHand = partRes.rows[0]?.stock_on_hand ?? null;
    } else {
      const partRead = await client.query(
        `SELECT stock_on_hand
         FROM spare_parts
         WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL`,
        [serialRow.part_id, tenantId]
      );
      stockOnHand = partRead.rows[0]?.stock_on_hand ?? null;
    }

    await client.query("COMMIT");
    res.json({
      item: {
        serial_number: serialRow.serial_number,
        serial_status: serialRow.serial_status,
        stock_on_hand: stockOnHand
      }
    });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

app.get("/api/gms/invoices", async (req, res) => {
  const { tenantId } = req.query;
  if (!tenantId) {
    return res.status(400).json({ message: "tenantId is required" });
  }
  try {
    const { rows } = await pool.query(
      `SELECT i.id, i.client_id, i.vehicle_id, i.job_card_id, i.invoice_number, i.invoice_date,
              i.subtotal_amount, i.tax_amount, i.discount_amount, i.grand_total,
              i.paid_amount, i.balance_due, i.payment_status,
              v.registration_number, c.full_name AS client_name
       FROM invoices i
       JOIN vehicles v ON v.id = i.vehicle_id AND v.tenant_id = i.tenant_id
       JOIN clients c ON c.id = i.client_id AND c.tenant_id = i.tenant_id
       WHERE i.tenant_id = $1::uuid AND i.is_active = TRUE AND i.deleted_at IS NULL
       ORDER BY i.invoice_date DESC, i.invoice_number DESC`,
      [tenantId]
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post("/api/gms/invoices/generate", async (req, res) => {
  const {
    tenantId,
    jobCardId,
    invoiceNumber,
    laborTaxPercent,
    discountAmount,
    createdBy
  } = req.body || {};

  if (!tenantId || !jobCardId || !invoiceNumber || !createdBy) {
    return res.status(400).json({
      message: "tenantId, jobCardId, invoiceNumber, and createdBy are required"
    });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const jobRes = await client.query(
      `SELECT id, client_id, vehicle_id, labor_amount
       FROM job_cards
       WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL`,
      [jobCardId, tenantId]
    );

    if (jobRes.rowCount === 0) {
      throw new Error("Job card not found for this tenant");
    }

    const job = jobRes.rows[0];
    const itemsRes = await client.query(
      `SELECT quantity, unit_rate, tax_rate_percent
       FROM job_card_items
       WHERE job_card_id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL`,
      [jobCardId, tenantId]
    );

    let itemsSubtotal = 0;
    let itemsTax = 0;
    for (const row of itemsRes.rows) {
      const sub = Number(row.quantity) * Number(row.unit_rate);
      const tax = sub * (Number(row.tax_rate_percent) / 100);
      itemsSubtotal += sub;
      itemsTax += tax;
    }

    const laborSub = Number(job.labor_amount || 0);
    const laborTaxRate = Number(laborTaxPercent || 0);
    const laborTax = laborSub * (laborTaxRate / 100);

    const subtotalAmount = Number((itemsSubtotal + laborSub).toFixed(2));
    const taxAmount = Number((itemsTax + laborTax).toFixed(2));
    const discountVal = Number(discountAmount || 0);
    const grandTotal = Math.max(0, Number((subtotalAmount + taxAmount - discountVal).toFixed(2)));

    const { rows } = await client.query(
      `INSERT INTO invoices (
         tenant_id, client_id, vehicle_id, job_card_id, invoice_number,
         invoice_date, subtotal_amount, tax_amount, discount_amount, grand_total,
         paid_amount, balance_due, payment_status, created_by, updated_by
       )
       VALUES (
         $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5,
         CURRENT_DATE, $6, $7, $8, $9,
         0.00, $9, 'UNPAID', $10, $10
       )
       RETURNING id, invoice_number, grand_total, balance_due, payment_status`,
      [
        tenantId,
        job.client_id,
        job.vehicle_id,
        jobCardId,
        invoiceNumber.trim().toUpperCase(),
        subtotalAmount,
        taxAmount,
        discountVal,
        grandTotal,
        createdBy.trim()
      ]
    );

    await client.query("COMMIT");
    res.status(201).json({ item: rows[0] });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

app.post("/api/gms/payments", async (req, res) => {
  const {
    tenantId,
    invoiceId,
    paymentMode,
    amountReceived,
    transactionRef,
    notes,
    createdBy
  } = req.body || {};

  const payAmt = Number(amountReceived || 0);
  if (!tenantId || !invoiceId || !paymentMode || !(payAmt > 0) || !createdBy) {
    return res.status(400).json({
      message: "tenantId, invoiceId, paymentMode, positive amountReceived, and createdBy are required"
    });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const invRes = await client.query(
      `SELECT id, client_id, grand_total, paid_amount, balance_due
       FROM invoices
       WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
       FOR UPDATE`,
      [invoiceId, tenantId]
    );

    if (invRes.rowCount === 0) {
      throw new Error("Invoice not found for this tenant");
    }

    const inv = invRes.rows[0];
    const currentDue = Number(inv.balance_due);
    if (payAmt - currentDue > 0.009) {
      throw new Error(`Payment (₹${payAmt.toFixed(2)}) exceeds balance due (₹${currentDue.toFixed(2)})`);
    }

    const newPaid = Number((Number(inv.paid_amount) + payAmt).toFixed(2));
    const newDue = Math.max(0, Number((currentDue - payAmt).toFixed(2)));
    const nextStatus = newDue === 0 ? "PAID" : "PARTIAL";

    const payInsert = await client.query(
      `INSERT INTO payments (
         tenant_id, invoice_id, client_id, payment_mode, amount_received,
         transaction_ref, notes, created_by, updated_by
       )
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $8)
       RETURNING id, amount_received, payment_mode, paid_at`,
      [
        tenantId,
        invoiceId,
        inv.client_id,
        paymentMode.trim(),
        payAmt,
        transactionRef ? transactionRef.trim() : null,
        notes ? notes.trim() : null,
        createdBy.trim()
      ]
    );

    const invUpdate = await client.query(
      `UPDATE invoices
       SET paid_amount = $3,
           balance_due = $4,
           payment_status = $5,
           updated_by = $6,
           updated_at = NOW()
       WHERE id = $1::uuid AND tenant_id = $2::uuid
       RETURNING id, invoice_number, grand_total, paid_amount, balance_due, payment_status`,
      [invoiceId, tenantId, newPaid, newDue, nextStatus, createdBy.trim()]
    );

    await client.query("COMMIT");
    res.status(201).json({
      payment: payInsert.rows[0],
      invoice: invUpdate.rows[0]
    });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

app.post("/api/gms/soft-delete", async (req, res) => {
  const { entityType, entityId, tenantId, updatedBy } = req.body || {};
  if (!entityType || !entityId || !tenantId || !updatedBy) {
    return res.status(400).json({
      message: "entityType, entityId, tenantId, and updatedBy are required"
    });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let result;

    if (entityType === "client") {
      const activeVeh = await client.query(
        `SELECT 1 FROM vehicles
         WHERE client_id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
         LIMIT 1`,
        [entityId, tenantId]
      );
      if (activeVeh.rowCount > 0) {
        throw new Error("Soft-delete active vehicles for this client first");
      }
      result = await client.query(
        `UPDATE clients
         SET is_active = FALSE, deleted_at = NOW(), updated_by = $3, updated_at = NOW()
         WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
         RETURNING id, is_active, deleted_at`,
        [entityId, tenantId, updatedBy.trim()]
      );
    } else if (entityType === "vehicle") {
      const activeJobs = await client.query(
        `SELECT 1 FROM job_cards
         WHERE vehicle_id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
         LIMIT 1`,
        [entityId, tenantId]
      );
      if (activeJobs.rowCount > 0) {
        throw new Error("Soft-delete active job cards for this vehicle first");
      }
      result = await client.query(
        `UPDATE vehicles
         SET is_active = FALSE, deleted_at = NOW(), updated_by = $3, updated_at = NOW()
         WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
         RETURNING id, is_active, deleted_at`,
        [entityId, tenantId, updatedBy.trim()]
      );
    } else if (entityType === "job_card") {
      const activeInv = await client.query(
        `SELECT 1 FROM invoices
         WHERE job_card_id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
         LIMIT 1`,
        [entityId, tenantId]
      );
      if (activeInv.rowCount > 0) {
        throw new Error("Cannot soft-delete a job card that has an active invoice");
      }
      result = await client.query(
        `UPDATE job_cards
         SET is_active = FALSE, deleted_at = NOW(), updated_by = $3, updated_at = NOW()
         WHERE id = $1::uuid AND tenant_id = $2::uuid AND is_active = TRUE AND deleted_at IS NULL
         RETURNING id, is_active, deleted_at`,
        [entityId, tenantId, updatedBy.trim()]
      );
    } else {
      throw new Error("Unsupported entityType; use client, vehicle, or job_card");
    }

    if (result.rowCount === 0) {
      throw new Error("Active record not found for this tenant");
    }

    await client.query("COMMIT");
    res.json({ item: result.rows[0] });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(400).json({ message: err.message });
  } finally {
    client.release();
  }
});

const ALLOWED_DISPATCH_KINDS = new Set(["BILL", "PHOTOS", "BILL_AND_PHOTOS"]);

app.get("/api/gms/whatsapp/logs", async (req, res) => {
  const { tenantId, dispatchKind, clientId } = req.query;
  if (!tenantId) {
    return res.status(400).json({ message: "tenantId is required" });
  }

  try {
    const params = [tenantId];
    const conditions = [
      "w.tenant_id = $1::uuid",
      "w.is_active = TRUE",
      "w.deleted_at IS NULL"
    ];

    if (dispatchKind && String(dispatchKind).toUpperCase() !== "ALL") {
      const normalizedKind = String(dispatchKind).toUpperCase();
      if (!ALLOWED_DISPATCH_KINDS.has(normalizedKind)) {
        return res.status(400).json({ message: "Invalid dispatchKind filter" });
      }
      params.push(normalizedKind);
      conditions.push(`w.dispatch_kind = $${params.length}`);
    }

    if (clientId && String(clientId).trim() !== "") {
      params.push(String(clientId).trim());
      conditions.push(`w.client_id = $${params.length}::uuid`);
    }

    const { rows } = await pool.query(
      `SELECT w.id, w.client_id, w.invoice_id, w.recipient_whatsapp, w.dispatch_kind,
              w.photo_count_sent, w.message_summary, w.delivery_status, w.sent_at,
              c.full_name AS client_name, inv.invoice_number
       FROM whatsapp_dispatch_logs w
       JOIN clients c ON c.id = w.client_id AND c.tenant_id = w.tenant_id
       LEFT JOIN invoices inv ON inv.id = w.invoice_id AND inv.tenant_id = w.tenant_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY w.sent_at DESC
       LIMIT 25`,
      params
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

app.post("/api/gms/whatsapp/logs", async (req, res) => {
  const {
    tenantId,
    clientId,
    vehicleId,
    jobCardId,
    invoiceId,
    recipientWhatsapp,
    dispatchKind,
    photoCountSent,
    messageSummary,
    createdBy
  } = req.body || {};

  if (!tenantId || !clientId || !recipientWhatsapp || !dispatchKind || !messageSummary || !createdBy) {
    return res.status(400).json({ message: "Missing required WhatsApp dispatch fields" });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO whatsapp_dispatch_logs (
         tenant_id, client_id, vehicle_id, job_card_id, invoice_id,
         recipient_whatsapp, dispatch_kind, photo_count_sent, message_summary,
         delivery_status, created_by, updated_by
       )
       VALUES (
         $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid,
         $6, $7, $8, $9, 'DISPATCHED', $10, $10
       )
       RETURNING id, sent_at`,
      [
        tenantId,
        clientId,
        vehicleId || null,
        jobCardId || null,
        invoiceId || null,
        recipientWhatsapp,
        dispatchKind,
        Number(photoCountSent || 0),
        messageSummary,
        createdBy.trim()
      ]
    );
    res.status(201).json({ item: rows[0] });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`GMS server running on http://localhost:${port}`);
});
