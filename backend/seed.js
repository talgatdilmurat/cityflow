// Seed script — populates cityflow DB with realistic London, Ontario data
// Run with: node backend/seed.js
require('dotenv').config();
const pool = require('./db');

async function seed() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Clear existing data in dependency order
    await client.query('DELETE FROM work_order_history');
    await client.query('DELETE FROM service_requests');
    await client.query('DELETE FROM work_orders');
    await client.query('DELETE FROM assets');
    await client.query('DELETE FROM staff');
    await client.query("SELECT setval('staff_id_seq', 1, false)");
    await client.query("SELECT setval('assets_id_seq', 1, false)");
    await client.query("SELECT setval('work_orders_id_seq', 1, false)");
    await client.query("SELECT setval('service_requests_id_seq', 1, false)");
    await client.query("SELECT setval('work_order_history_id_seq', 1, false)");

    // ── STAFF ──────────────────────────────────────────────────────────────
    const staffResult = await client.query(`
      INSERT INTO staff (name, role, email) VALUES
        ('Maria Santos',  'admin',      'm.santos@london.ca'),
        ('James Okafor',  'supervisor', 'j.okafor@london.ca'),
        ('Priya Nair',    'field_tech', 'p.nair@london.ca'),
        ('Derek Wolfe',   'field_tech', 'd.wolfe@london.ca'),
        ('Aisha Mbeki',   'field_tech', 'a.mbeki@london.ca'),
        ('Tom Reeves',    'supervisor', 't.reeves@london.ca')
      RETURNING id
    `);
    const [maria, james, priya, derek, aisha, tom] = staffResult.rows.map(r => r.id);
    console.log('✓ Staff seeded');

    // ── ASSETS (30) ────────────────────────────────────────────────────────
    const assetsResult = await client.query(`
      INSERT INTO assets (name, type, status, lat, lng, address, ward, installed_date, last_inspected, notes) VALUES
        -- Fire Hydrants
        ('FH-001 Oxford & Richmond',    'fire_hydrant', 'active',           43.0132, -81.2765, '285 Oxford St W',         'Ward 13', '2015-04-10', '2024-11-15', NULL),
        ('FH-002 Dundas & Clarence',    'fire_hydrant', 'active',           43.0011, -81.2337, '412 Dundas St',           'Ward 14', '2013-06-22', '2024-09-30', NULL),
        ('FH-003 Wellington & York',    'fire_hydrant', 'needs_inspection', 42.9889, -81.2456, '101 Wellington Rd S',     'Ward 4',  '2011-08-14', '2023-06-01', 'Corrosion noted on valve stem'),
        ('FH-004 Commissioners Rd',     'fire_hydrant', 'active',           42.9751, -81.2598, '1450 Commissioners Rd W', 'Ward 9',  '2017-03-05', '2025-01-20', NULL),
        ('FH-005 Wharncliffe & Emery',  'fire_hydrant', 'under_repair',     43.0065, -81.2832, '620 Wharncliffe Rd N',    'Ward 6',  '2012-11-30', '2024-08-10', 'Broken cap — replacement ordered'),

        -- Streetlights
        ('SL-001 King St & Talbot',     'streetlight', 'active',           43.0012, -81.2524, '200 King St',             'Ward 14', '2018-02-14', '2025-02-28', NULL),
        ('SL-002 Adelaide & Queens',    'streetlight', 'needs_inspection', 43.0045, -81.2471, '155 Adelaide St N',       'Ward 13', '2016-07-19', '2023-12-15', 'Dimming intermittently reported by residents'),
        ('SL-003 Richmond & Central',   'streetlight', 'active',           43.0088, -81.2502, '333 Richmond St',         'Ward 13', '2020-03-22', '2025-01-10', NULL),
        ('SL-004 Fanshawe Park Rd',     'streetlight', 'active',           43.0271, -81.2655, '1200 Fanshawe Park Rd W', 'Ward 5',  '2019-09-01', '2024-12-05', NULL),
        ('SL-005 Southdale & Ernest',   'streetlight', 'decommissioned',   42.9688, -81.2539, '900 Southdale Rd W',      'Ward 9',  '2005-05-30', '2022-03-10', 'Decommissioned — replaced by LED cluster'),

        -- Benches
        ('BN-001 Victoria Park Main',   'bench', 'active',           43.0023, -81.2461, 'Victoria Park, London ON', 'Ward 14', '2019-05-01', '2024-07-22', NULL),
        ('BN-002 Harris Park Riverside','bench', 'active',           43.0054, -81.2789, 'Harris Park, Thames Path',  'Ward 6',  '2021-06-10', '2024-09-14', NULL),
        ('BN-003 Springbank Dr',        'bench', 'needs_inspection', 43.0010, -81.3012, '1600 Springbank Dr',        'Ward 6',  '2017-04-18', '2023-08-30', 'Warped slats — safety concern'),
        ('BN-004 Gibbons Park Path',    'bench', 'active',           43.0215, -81.2600, 'Gibbons Park',              'Ward 5',  '2020-08-05', '2025-01-15', NULL),
        ('BN-005 Storybook Gardens',    'bench', 'under_repair',     42.9895, -81.2980, 'Storybook Gardens',         'Ward 6',  '2016-06-12', '2024-10-01', 'Vandalism damage — repainting scheduled'),

        -- Road Signs
        ('RS-001 STOP Oxford & Wharn.', 'road_sign', 'active',           43.0130, -81.2835, '590 Oxford St W',          'Ward 6',  '2020-01-15', '2024-11-30', NULL),
        ('RS-002 Yield Wellington N',   'road_sign', 'active',           42.9902, -81.2450, '750 Wellington Rd N',      'Ward 14', '2019-03-22', '2024-10-18', NULL),
        ('RS-003 Speed 40 Dundas W',    'road_sign', 'needs_inspection', 43.0005, -81.2210, '1100 Dundas St E',         'Ward 15', '2015-07-07', '2023-05-20', 'Reflective coating faded'),
        ('RS-004 No Parking Richmond',  'road_sign', 'active',           43.0095, -81.2510, '500 Richmond St',          'Ward 13', '2022-02-10', '2025-02-01', NULL),
        ('RS-005 STOP Baseline & Col.', 'road_sign', 'decommissioned',   42.9631, -81.2660, '2100 Baseline Rd W',       'Ward 9',  '2008-09-14', '2021-11-25', 'Removed — intersection redesigned'),

        -- Storm Drains
        ('SD-001 Dundas & Rectory',     'storm_drain', 'active',           43.0018, -81.2280, '1650 Dundas St E',        'Ward 15', '2014-11-20', '2024-08-15', NULL),
        ('SD-002 Commissioners W',      'storm_drain', 'active',           42.9750, -81.2660, '900 Commissioners Rd W',  'Ward 9',  '2016-04-30', '2024-06-20', NULL),
        ('SD-003 Wharncliffe Lowpt',    'storm_drain', 'needs_inspection', 43.0052, -81.2810, '710 Wharncliffe Rd S',    'Ward 6',  '2012-08-08', '2023-03-15', 'Partial blockage reported — leaf accumulation'),
        ('SD-004 Springbank & Wonderland','storm_drain','active',          43.0030, -81.3010, '2000 Springbank Dr',      'Ward 6',  '2018-05-25', '2025-01-30', NULL),
        ('SD-005 Fanshawe & Highbury',  'storm_drain', 'active',           43.0240, -81.2380, '1900 Fanshawe Park Rd E', 'Ward 7',  '2020-10-12', '2024-11-01', NULL),

        -- Traffic Signals
        ('TS-001 Oxford & Richmond',    'traffic_signal', 'active',           43.0133, -81.2760, '290 Oxford St W',         'Ward 13', '2017-09-15', '2025-03-01', NULL),
        ('TS-002 Dundas & Wellington',  'traffic_signal', 'active',           43.0008, -81.2455, '300 Dundas St',            'Ward 14', '2016-06-20', '2024-12-10', NULL),
        ('TS-003 Highbury & Huron',     'traffic_signal', 'under_repair',     43.0100, -81.2285, '1250 Highbury Ave N',      'Ward 7',  '2013-04-05', '2024-09-05', 'Signal timing controller replaced'),
        ('TS-004 Commissioners & Pond', 'traffic_signal', 'active',           42.9742, -81.2710, '1700 Commissioners Rd W',  'Ward 9',  '2019-11-18', '2025-02-15', NULL),
        ('TS-005 Southdale & Wonderland','traffic_signal','active',           42.9682, -81.2820, '1800 Southdale Rd W',      'Ward 9',  '2021-07-30', '2025-01-22', NULL)
      RETURNING id
    `);

    const assetIds = assetsResult.rows.map(r => r.id);
    console.log('✓ Assets seeded (30)');

    // ── WORK ORDERS (20) — individual inserts to avoid parameter numbering issues ──
    const now = new Date();
    const daysAgo = (d) => new Date(now - d * 86400000).toISOString();

    // Helper: insert one work order and return its id
    async function insertWO(asset_id, title, description, type, priority, status, assigned_to, est, actual, resolution, created, resolved) {
      const r = await client.query(
        `INSERT INTO work_orders
           (asset_id, title, description, type, priority, status, assigned_to,
            estimated_hours, actual_hours, resolution_notes, created_at, resolved_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [asset_id, title, description, type, priority, status, assigned_to,
         est, actual, resolution, created, resolved]
      );
      return r.rows[0].id;
    }

    const w = [];  // store ids in order

    w.push(await insertWO(assetIds[0],  'Annual hydrant flow test — FH-001',               'Conduct annual flow test per NFPA 291. Check cap threads, paint condition, and valve operation.',                                                     'inspection',   'medium',   'resolved',    maria,  3.0,  2.5,  'Flow test completed. GPM within spec. Painted yellow. No defects found.',                              daysAgo(85), daysAgo(82)));
    w.push(await insertWO(assetIds[1],  'Hydrant valve seized — FH-002',                   'Resident reported hydrant valve will not turn during neighbour flush. Requires lubrication and possible actuator replacement.',                          'repair',       'high',     'closed',      james,  4.0,  5.5,  'Actuator fully replaced. Valve now operates correctly. Tagged and logged.',                             daysAgo(79), daysAgo(75)));
    w.push(await insertWO(assetIds[6],  'Streetlight out — SL-002 Adelaide',               'Three consecutive nights of outage reported via 311. Lamp and driver suspected. Requires bucket truck access.',                                          'repair',       'high',     'in_progress', priya,  2.0,  null, null,                                                                                                   daysAgo(60), null));
    w.push(await insertWO(assetIds[14], 'Bench vandalism repair — BN-005 Storybook',       'Bench slats spray-painted with graffiti. Sand and repaint all surfaces. Replace one broken slat.',                                                       'repair',       'low',      'assigned',    derek,  4.0,  null, null,                                                                                                   daysAgo(45), null));
    w.push(await insertWO(assetIds[22], 'Storm drain inspection — SD-003 Wharncliffe',     'Inspections team flagged partial blockage during last survey. Camera inspection and jetting required.',                                                   'inspection',   'medium',   'open',        null,   3.5,  null, null,                                                                                                   daysAgo(40), null));
    w.push(await insertWO(assetIds[25], 'Traffic signal timing review — TS-001',           'Peak hour congestion complaints on Oxford corridor. Review and optimize signal cycle timing to reduce eastbound queue.',                                  'maintenance',  'medium',   'in_progress', maria,  8.0,  null, null,                                                                                                   daysAgo(35), null));
    w.push(await insertWO(assetIds[4],  'Emergency hydrant replacement — FH-005',          'Broken hydrant cap discovered during patrol. Out of service until cap and barrel replaced. High priority due to fire risk.',                              'emergency',    'critical', 'in_progress', james,  6.0,  null, null,                                                                                                   daysAgo(14), null));
    w.push(await insertWO(assetIds[17], 'Sign reflectivity test — RS-003 Dundas',          'OMTC inspection triggered annual reflectivity test on speed signs Dundas corridor. Replace if below standard.',                                          'inspection',   'low',      'resolved',    priya,  2.0,  1.5,  'Reflectivity below RA2 standard. Sign replaced with Type IX sheeting. Compliant.',                    daysAgo(72), daysAgo(70)));
    w.push(await insertWO(assetIds[9],  'Decommission streetlight — SL-005 Southdale',     'LED cluster installation complete. Remove and dispose of old sodium-vapour pole per disposal guidelines.',                                               'replacement',  'low',      'closed',      derek,  5.0,  4.0,  'Old pole removed and recycled. Site restored. Closure documented.',                                    daysAgo(88), daysAgo(83)));
    w.push(await insertWO(assetIds[27], 'Traffic signal controller replacement — TS-003',  'Aging NEMA controller at Highbury & Huron exhibiting erratic phase skips. Replace with modern adaptive controller.',                                     'replacement',  'high',     'in_progress', maria,  12.0, null, null,                                                                                                   daysAgo(20), null));
    w.push(await insertWO(assetIds[3],  'Quarterly inspection — FH-004 Commissioners',    'Q1 scheduled inspection. Test valve, measure thread condition, confirm colour coding is correct for hydrant class.',                                      'inspection',   'low',      'open',        null,   2.0,  null, null,                                                                                                   daysAgo(30), null));
    w.push(await insertWO(assetIds[12], 'Fix loose bench — BN-003 Springbank',             'Bench rocking reported. Anchor bolts need retightening. Check concrete footing condition.',                                                               'maintenance',  'medium',   'assigned',    priya,  1.5,  null, null,                                                                                                   daysAgo(25), null));
    w.push(await insertWO(assetIds[20], 'Storm drain jetting — SD-001 Dundas',             'Preventive maintenance jetting before spring thaw to clear sediment from drain basin.',                                                                  'maintenance',  'low',      'resolved',    derek,  3.0,  2.0,  'Drain cleared. 12 kg of sediment removed. Flow rate normal.',                                          daysAgo(55), daysAgo(53)));
    w.push(await insertWO(assetIds[19], 'Road sign replacement — RS-005 Baseline',         'Old decommissioned sign post needs removal and site restoration per engineering directive.',                                                              'replacement',  'low',      'closed',      james,  2.5,  2.0,  'Post removed. Bolt holes sealed with cold patch. Site clear.',                                         daysAgo(90), daysAgo(86)));
    w.push(await insertWO(assetIds[26], 'Emergency signal repair — TS-002 Dundas & Wellington', 'Signal head dark due to power surge. Pedestrian crossing at risk. Emergency service call.',                                                         'emergency',    'critical', 'resolved',    maria,  4.0,  3.5,  'Blown fuse replaced and surge protector installed. All phases confirmed operational.',                  daysAgo(18), daysAgo(17)));
    w.push(await insertWO(assetIds[5],  'Annual LED audit — SL-001 King St',               'Inspect all LED fixtures on King St corridor for thermal damage, lens crazing, or driver failure.',                                                      'inspection',   'medium',   'open',        null,   3.0,  null, null,                                                                                                   daysAgo(10), null));
    w.push(await insertWO(assetIds[2],  'Hydrant corrosion repair — FH-003 Wellington',   'Corrosion on valve stem noted during last inspection. Wire brush, treat, and apply corrosion-resistant coating.',                                         'repair',       'medium',   'assigned',    priya,  3.0,  null, null,                                                                                                   daysAgo(22), null));
    w.push(await insertWO(assetIds[10], 'Graffiti removal — BN-001 Victoria Park',         'Graffiti tags on bench backrest. Pressure wash and apply anti-graffiti coating.',                                                                        'maintenance',  'low',      'open',        null,   2.0,  null, null,                                                                                                   daysAgo(8),  null));
    w.push(await insertWO(assetIds[28], 'Signal coordination study — TS-004 & TS-005',     'Traffic operations requested green-wave coordination study for Commissioners corridor to improve arterial throughput.',                                  'maintenance',  'medium',   'on_hold',     maria,  16.0, null, null,                                                                                                   daysAgo(5),  null));
    w.push(await insertWO(assetIds[0],  'New hydrant commissioning — FH-001 post-repair',  'Post-repair flow test and commissioning check before returning FH-001 to active service.',                                                               'inspection',   'high',     'open',        null,   2.0,  null, null,                                                                                                   daysAgo(3),  null));

    console.log('✓ Work Orders seeded (20)');

    // ── WORK ORDER HISTORY — individual inserts keyed to real WO ids ──
    const historyRows = [
      [w[0],  null,          'open',        maria, 'Work order created',                    '85 days'],
      [w[0],  'open',        'assigned',    maria, 'Assigned to Priya for Q1 round',        '84 days'],
      [w[0],  'assigned',    'resolved',    maria, 'Inspection complete, all checks passed','82 days'],
      [w[1],  null,          'open',        maria, 'Work order created',                    '79 days'],
      [w[1],  'open',        'in_progress', james, 'On site — valve investigation',         '78 days'],
      [w[1],  'in_progress', 'resolved',    james, 'Actuator replaced',                     '75 days'],
      [w[1],  'resolved',    'closed',      maria, 'Closure verified by supervisor',         '74 days'],
      [w[2],  null,          'open',        maria, 'Work order created from 311 report',    '60 days'],
      [w[2],  'open',        'assigned',    james, 'Bucket truck scheduled',                '58 days'],
      [w[2],  'assigned',    'in_progress', priya, 'On site, awaiting parts',               '10 days'],
      [w[3],  null,          'open',        maria, 'Work order created',                    '45 days'],
      [w[3],  'open',        'assigned',    james, 'Derek assigned for park run',           '44 days'],
      [w[6],  null,          'open',        maria, 'EMERGENCY — hydrant out of service',    '14 days'],
      [w[6],  'open',        'in_progress', james, 'Emergency crew dispatched',             '14 days'],
      [w[7],  null,          'open',        maria, 'Inspection scheduled',                  '72 days'],
      [w[7],  'open',        'in_progress', priya, 'On site, testing',                      '71 days'],
      [w[7],  'in_progress', 'resolved',    priya, 'Sign replaced',                         '70 days'],
      [w[14], null,          'open',        maria, 'Emergency — signal dark',               '18 days'],
      [w[14], 'open',        'in_progress', maria, 'Emergency crew on site',                '18 days'],
      [w[14], 'in_progress', 'resolved',    maria, 'Signal restored',                       '17 days'],
    ];

    for (const [wo_id, old_s, new_s, by, notes, interval] of historyRows) {
      await client.query(
        `INSERT INTO work_order_history (work_order_id, old_status, new_status, changed_by, notes, changed_at)
         VALUES ($1, $2, $3, $4, $5, NOW() - INTERVAL '${interval}')`,
        [wo_id, old_s, new_s, by, notes]
      );
    }
    console.log('✓ Work order history seeded');

    // ── SERVICE REQUESTS (15) ──────────────────────────────────────────────
    await client.query(`
      INSERT INTO service_requests
        (title, description, submitter_name, submitter_email, lat, lng, address,
         status, ai_category, ai_priority, ai_summary, ai_recommended_action, created_at)
      VALUES
        ('Large pothole on Dundas St E',
         'There is a massive pothole near 1400 Dundas St E that has damaged my tire. It is about 30cm wide and 10cm deep and has been there for at least two weeks.',
         'Gordon Tillman', 'g.tillman@gmail.com', 43.0015, -81.2290, '1400 Dundas St E',
         'triaged', 'pothole', 'high',
         'A large pothole approximately 30cm wide and 10cm deep has been reported on Dundas St E, causing vehicle damage. The defect has existed for at least two weeks and poses a significant risk to motorists.',
         'Dispatch a roads crew within 24 hours to assess and cold-patch or mill the affected section.',
         NOW() - INTERVAL '12 days'),

        ('Streetlight out — Adelaide & Queens for 1 week',
         'The streetlight at the corner of Adelaide and Queens Ave has been dark for about a week. The intersection feels very unsafe at night especially with students walking to Western.',
         'Sandra Kowalski', 's.kowalski@uwo.ca', 43.0045, -81.2470, '155 Adelaide St N',
         'triaged', 'broken_light', 'high',
         'A streetlight at Adelaide and Queens Ave has been non-functional for approximately one week, creating unsafe conditions for pedestrians, particularly students. The darkness at this intersection increases the risk of accidents and crime.',
         'Create a priority repair work order and schedule a crew with a bucket truck to inspect and replace the lamp or driver unit.',
         NOW() - INTERVAL '9 days'),

        ('Graffiti on bench at Victoria Park',
         'Someone has tagged the bench near the main fountain in Victoria Park with spray paint. It says something offensive. There are kids around there every day.',
         'Bridget Osagie', NULL, 43.0023, -81.2461, 'Victoria Park, London ON',
         'triaged', 'vandalism', 'medium',
         'Graffiti with offensive content has been applied to a bench near the main fountain in Victoria Park, a high-traffic area frequented by children. The vandalism detracts from the park environment and may be distressing to visitors.',
         'Schedule a parks crew to pressure wash and repaint the bench, and apply an anti-graffiti coating to prevent recurrence.',
         NOW() - INTERVAL '7 days'),

        ('Flooding at Wharncliffe & Oxford intersection',
         'Every time it rains the intersection at Wharncliffe and Oxford floods. Yesterday after the storm there was easily 20cm of standing water blocking traffic. Storm drain might be blocked.',
         'Ahmed Khalil', 'a.khalil@hotmail.com', 43.0130, -81.2832, '590 Oxford St W',
         'triaged', 'flooding', 'critical',
         'Recurring flooding at the Wharncliffe and Oxford intersection reaches 20cm depth after rainfall events, completely blocking traffic. The flooding is likely caused by a blocked or undersized storm drain and represents a safety hazard and potential property damage risk.',
         'Dispatch storm water crew immediately to inspect and clear the drain at this intersection, and flag for a capacity review with engineering.',
         NOW() - INTERVAL '5 days'),

        ('Large fallen tree blocking path at Harris Park',
         'A big tree has fallen across the path along the Thames in Harris Park. It is completely blocking the cycling and walking path. Happened last night during the wind storm.',
         'Maureen Tran', 'mo.tran@rogers.ca', 43.0054, -81.2789, 'Harris Park, Thames Path',
         'triaged', 'fallen_tree', 'high',
         'A large tree has fallen across the multi-use path along the Thames River in Harris Park following a wind storm, completely obstructing pedestrian and cyclist access. The obstruction poses a safety hazard and inconveniences a high volume of daily path users.',
         'Deploy parks crew with chainsaw to cut and remove the fallen tree within the day, and inspect adjacent trees for additional risk.',
         NOW() - INTERVAL '3 days'),

        ('Illegal dumping behind Dundas plaza',
         'Someone has dumped a bunch of old furniture and appliances in the alley behind the strip mall at 1650 Dundas St E. Mattresses, a fridge, boxes of garbage. Been there two days.',
         'Kevin Morrow', NULL, 43.0018, -81.2280, '1650 Dundas St E',
         'triaged', 'illegal_dumping', 'medium',
         'A significant quantity of illegally dumped furniture and appliances including mattresses and a refrigerator has been deposited in an alley on Dundas St E over the past two days. The dump poses environmental and aesthetic concerns and may attract additional illegal dumping.',
         'Schedule a by-law officer to document and photograph the site, and arrange a municipal waste crew pickup within 48 hours.',
         NOW() - INTERVAL '2 days'),

        ('Potholes all along Richmond St near Fanshawe',
         'The section of Richmond St between Fanshawe College and Oxford Street is absolutely full of potholes from the winter. At least 6 or 7 of them. Really rough on vehicles.',
         'Diane Osei', 'd.osei@fanshawec.ca', 43.0220, -81.2505, '1000 Richmond St N',
         'pending', NULL, NULL, NULL, NULL,
         NOW() - INTERVAL '1 day'),

        ('Broken playground equipment near Gibbons Park',
         'The climbing structure next to Gibbons Park has a broken rung that a child could fall through. My son almost fell. This is really dangerous for kids.',
         'Robert Sinclair', 'r.sinclair@gmail.com', 43.0215, -81.2600, 'Gibbons Park',
         'pending', NULL, NULL, NULL, NULL,
         NOW() - INTERVAL '18 hours'),

        ('Noise complaint — construction at 3am on Dundas',
         'There has been construction equipment running at 3am near 1200 Dundas St E for the past three nights. Jackhammering and concrete trucks. This is way outside allowed hours.',
         'Lisa Chen', 'l.chen@outlook.com', 43.0010, -81.2310, '1200 Dundas St E',
         'pending', NULL, NULL, NULL, NULL,
         NOW() - INTERVAL '15 hours'),

        ('Storm drain clogged on Springbank Dr',
         'The storm drain at Springbank and Wonderland has been backed up for a week. Water pools on the road after any rain. Worried about it getting worse.',
         'Paul Bergstrom', NULL, 43.0030, -81.3010, '2000 Springbank Dr',
         'pending', NULL, NULL, NULL, NULL,
         NOW() - INTERVAL '10 hours'),

        ('Fire hydrant leaking on Oxford St W',
         'The fire hydrant near 285 Oxford St W has a slow leak from the base. Water running down the gutter for two days. Seems like a significant waste.',
         'Theresa Kamara', 't.kamara@gmail.com', 43.0132, -81.2765, '285 Oxford St W',
         'pending', NULL, NULL, NULL, NULL,
         NOW() - INTERVAL '8 hours'),

        ('Faded yield sign on Wellington Rd',
         'The yield sign at the bottom of Wellington Rd N heading toward downtown has almost no reflectivity left. Nearly impossible to see at night. Dangerous.',
         NULL, NULL, 42.9902, -81.2450, '750 Wellington Rd N',
         'triaged', 'broken_light', 'medium',
         'A yield sign on Wellington Rd N has severely deteriorated reflectivity making it nearly invisible at night, creating a road safety hazard particularly during low-visibility conditions. Drivers may not yield appropriately at the intersection, increasing collision risk.',
         'Schedule roads signage crew to replace the yield sign with new Type IX high-reflectivity sheeting as per OMTC standards.',
         NOW() - INTERVAL '4 days'),

        ('Debris in road after storm — Commissioners W',
         'Branch debris and a piece of broken fence are in the travel lane on Commissioners Rd W near Pond Mills Rd. About 1.5m of fence across the right lane. Cars swerving around it.',
         'Yolanda Ferreira', 'y.ferreira@rogers.ca', 42.9742, -81.2710, '1700 Commissioners Rd W',
         'triaged', 'fallen_tree', 'critical',
         'A section of broken fence measuring approximately 1.5 metres is obstructing the right travel lane on Commissioners Rd W, forcing vehicles to merge and creating an immediate collision hazard. The obstruction requires urgent removal to restore safe traffic flow.',
         'Dispatch road crew immediately to remove the obstruction and restore lane availability; notify traffic operations if flagging is required in the interim.',
         NOW() - INTERVAL '6 hours'),

        ('Graffiti on road sign — Highbury Ave',
         'Someone has painted over the street name sign on Highbury Ave N at the Huron St intersection. You can barely read it. Kids probably did it over the weekend.',
         'Frank Oduya', NULL, 43.0100, -81.2285, '1250 Highbury Ave N',
         'pending', NULL, NULL, NULL, NULL,
         NOW() - INTERVAL '3 hours'),

        ('Bench missing from Springbank Dr stop',
         'The bench that used to be at the transit stop on Springbank Dr near Commissioners has been missing for a couple weeks. Elderly transit users are standing for long periods.',
         'Nancy Wouters', 'n.wouters@hotmail.com', 43.0010, -81.3012, '1600 Springbank Dr',
         'pending', NULL, NULL, NULL, NULL,
         NOW() - INTERVAL '1 hour')
    `);
    console.log('✓ Service requests seeded (15)');

    await client.query('COMMIT');
    console.log('\n✅ Seed complete — cityflow database is ready.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Seed failed:', err.message);
    throw err;
  } finally {
    client.release();
    pool.end();
  }
}

seed().catch(err => {
  console.error(err);
  process.exit(1);
});
