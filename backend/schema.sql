-- CityFlow database schema
-- Run this against a PostgreSQL database named 'cityflow'
-- createdb cityflow && psql -d cityflow -f backend/schema.sql

CREATE TABLE staff (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  role VARCHAR(50) NOT NULL CHECK (role IN ('admin', 'supervisor', 'field_tech')),
  email VARCHAR(150) UNIQUE NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE assets (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  type VARCHAR(50) NOT NULL CHECK (type IN ('fire_hydrant', 'streetlight', 'bench', 'road_sign', 'storm_drain', 'traffic_signal')),
  status VARCHAR(50) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'needs_inspection', 'under_repair', 'decommissioned')),
  lat DECIMAL(10, 8) NOT NULL,
  lng DECIMAL(11, 8) NOT NULL,
  address VARCHAR(200),
  ward VARCHAR(50),
  installed_date DATE,
  last_inspected DATE,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE work_orders (
  id SERIAL PRIMARY KEY,
  asset_id INTEGER REFERENCES assets(id) ON DELETE SET NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  type VARCHAR(50) NOT NULL CHECK (type IN ('maintenance', 'repair', 'inspection', 'emergency', 'replacement')),
  priority VARCHAR(20) NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  status VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed')),
  assigned_to INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  estimated_hours DECIMAL(5,2),
  actual_hours DECIMAL(5,2),
  resolution_notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  resolved_at TIMESTAMP
);

CREATE TABLE service_requests (
  id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  submitter_name VARCHAR(100),
  submitter_email VARCHAR(150),
  lat DECIMAL(10, 8),
  lng DECIMAL(11, 8),
  address VARCHAR(200),
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'triaged', 'linked', 'resolved', 'rejected')),
  ai_category VARCHAR(50),
  ai_priority VARCHAR(20),
  ai_summary TEXT,
  ai_recommended_action TEXT,
  linked_work_order_id INTEGER REFERENCES work_orders(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE work_order_history (
  id SERIAL PRIMARY KEY,
  work_order_id INTEGER REFERENCES work_orders(id) ON DELETE CASCADE,
  old_status VARCHAR(30),
  new_status VARCHAR(30),
  changed_by INTEGER REFERENCES staff(id) ON DELETE SET NULL,
  notes TEXT,
  changed_at TIMESTAMP DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_work_orders_updated_at
  BEFORE UPDATE ON work_orders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_service_requests_updated_at
  BEFORE UPDATE ON service_requests
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
