/**
 * CPD Scheduler & Admin Portal Backend (Code.gs)
 * AE Skills Portal (aeskills.github.io/CPD)
 *
 * Professional Multi-State Architecture (v3 — Multi-Session per Date):
 *
 * 1. Admin Sessions Sheet ("Admin Sessions"):
 *    Row 1: Merged State Headers (8 columns each)
 *    Row 2: Sub-headers per state:
 *       Timestamp | Session Date | Organiser Name | Session Name | Session Time | Tutorial Link | Slot Status | Total Teacher Present in Session
 *    Row 3+: One row PER session. Same date can have multiple rows (= multiple sessions on that day).
 *
 * 2. Per-State Booking Tabs:
 *    - "CPD Bookings (Chain/Retail)"
 *    - "CPD Bookings (UP)"
 *    - "CPD Bookings (GA)"
 *    - "CPD Bookings (DL)"
 *    - "CPD Bookings (Uttarakhand)"
 *    - "CPD Bookings (GJ)"
 *    Columns: A: Timestamp | B: Session Date | C: Session Name | D: SPOC Name | E: SPOC Phone | F: SPOC Email | G: School Name | H: Total Teachers | I: Reminder Sent | J: Teams Link
 */

const SHEET_BOOKINGS_NAME = 'CPD Bookings';
const SHEET_ADMIN_TAB_NAME = 'Admin Sessions';
const DEFAULT_TEAMS_MEETING_LINK = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_CPDSession_AEskills%40thread.v2/0';

const COLS_PER_STATE = 8;

const STATE_TAB_MAP = {
  'CR': 'CPD Bookings (Chain/Retail)',
  'UP': 'CPD Bookings (UP)',
  'GA': 'CPD Bookings (GA)',
  'DL': 'CPD Bookings (DL)',
  'UT': 'CPD Bookings (Uttarakhand)',
  'GJ': 'CPD Bookings (GJ)'
};

// 8 columns per state (1-indexed column offsets)
const STATE_COL_OFFSETS = {
  'CR': 1,   // A-H   (cols 1–8)
  'UP': 9,   // I-P   (cols 9–16)
  'GA': 17,  // Q-X   (cols 17–24)
  'DL': 25,  // Y-AF  (cols 25–32)
  'UT': 33,  // AG-AN (cols 33–40)
  'GJ': 41   // AO-AV (cols 41–48)
};

const TOTAL_ADMIN_COLS = 48; // 6 states × 8 columns

/**
 * Handle incoming GET requests
 */
function doGet(e) {
  try {
    const action = (e && e.parameter && e.parameter.action) ? safeString(e.parameter.action) : 'getBookings';

    setupAdminSessionsLayout();

    const sessionConfigs = fetchAdminSessionsMap();
    const bookingsMap = fetchBookingsMap(action === 'getAdminData');

    if (action === 'getAdminData') {
      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        sessionConfigs: sessionConfigs,
        bookings: bookingsMap
      })).setMimeType(ContentService.MimeType.JSON);
    }

    const publicBookingsList = [];
    Object.keys(bookingsMap).forEach(stKey => {
      const list = bookingsMap[stKey];
      list.forEach(b => {
        if (b.schoolName && b.schoolName !== 'undefined') {
          const parts = stKey.split('_');
          const st = parts.length > 1 ? parts[0] : (b.state || 'UP');
          const dateVal = parts.length > 1 ? parts[1] : stKey;

          publicBookingsList.push({
            date: dateVal,
            state: st,
            sessionName: b.sessionName || (sessionConfigs[stKey] ? sessionConfigs[stKey].sessionName : 'CPD Session'),
            schoolName: b.schoolName || 'Scheduled School',
            spocName: b.spocName || 'SPOC Contact'
          });
        }
      });
    });

    return ContentService.createTextOutput(JSON.stringify({
      status: 'success',
      sessionConfigs: sessionConfigs,
      bookings: publicBookingsList
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({
      status: 'error',
      message: error.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Handle incoming POST requests
 */
function doPost(e) {
  try {
    let payload;
    if (e && e.postData && e.postData.contents) {
      payload = JSON.parse(e.postData.contents);
    } else if (e && e.parameter) {
      payload = e.parameter;
    } else {
      throw new Error('No post payload received');
    }

    const action = safeString(payload.action) || 'createBooking';
    const state = safeString(payload.state || 'CR').toUpperCase();

    setupAdminSessionsLayout();

    // CLEAR ALL DATA & START FRESH
    if (action === 'clearAllData') {
      const adminSheet = setupAdminSessionsLayout();
      const lastAdminRow = adminSheet.getLastRow();
      if (lastAdminRow >= 3) {
        adminSheet.deleteRows(3, lastAdminRow - 2);
      }

      ['CR', 'UP', 'GA', 'DL', 'UT', 'GJ'].forEach(st => {
        const bSheet = getOrCreateBookingsSheet(st);
        const lastBRow = bSheet.getLastRow();
        if (lastBRow >= 2) {
          bSheet.deleteRows(2, lastBRow - 1);
        }
      });

      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        message: 'All session configurations and bookings cleared. Fresh start initialized.'
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // ─────────────────────────────────────────────────────────────
    // 1. Admin Saving Session Config (supports multi-session per date)
    //    Frontend sends: { sessions: "[{...},{...}]" } OR legacy single fields
    // ─────────────────────────────────────────────────────────────
    if (action === 'saveSessionConfig') {
      const dateStr = safeString(payload.sessionDate);
      if (!dateStr) {
        throw new Error('Missing session date');
      }

      let sessionsToSave = [];
      let hasExplicitSessionsArray = false;

      // Try parsing sessions JSON array from frontend
      const sessionsStr = safeString(payload.sessions);
      if (sessionsStr) {
        try {
          const parsed = JSON.parse(sessionsStr);
          if (Array.isArray(parsed)) {
            sessionsToSave = parsed;
            hasExplicitSessionsArray = true;
          }
        } catch (e) {}
      }

      // Fallback: single session from legacy fields (only when no explicit sessions array was sent)
      if (!hasExplicitSessionsArray && sessionsToSave.length === 0) {
        sessionsToSave.push({
          organiserName: safeString(payload.organiserName) || 'Surbhi Tyagi',
          sessionName: safeString(payload.sessionName) || 'CPD Session',
          sessionTime: safeString(payload.sessionTime) || '',
          tutorialLink: safeString(payload.tutorialLink) || '',
          slotStatus: safeString(payload.slotStatus) || 'SCHEDULE',
          teachersPresent: safeString(payload.teachersPresent) || ''
        });
      }

      saveAdminSessionsToSheet(dateStr, sessionsToSave, state);

      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        message: 'Admin session configuration saved for ' + state + ' on ' + dateStr + ' (' + sessionsToSave.length + ' session(s))'
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // ─────────────────────────────────────────────────────────────
    // 1b. Admin Cancelling a Session (removes session & cleans up sheet row)
    // ─────────────────────────────────────────────────────────────
    if (action === 'cancelSession') {
      const dateStr = safeString(payload.sessionDate);
      if (!dateStr) {
        throw new Error('Missing session date');
      }

      let remainingSessions = [];
      const sessionsStr = safeString(payload.sessions || payload.remainingSessions);
      if (sessionsStr) {
        try {
          const parsed = JSON.parse(sessionsStr);
          if (Array.isArray(parsed)) {
            remainingSessions = parsed;
          }
        } catch (e) {}
      }

      saveAdminSessionsToSheet(dateStr, remainingSessions, state);

      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        message: 'Session cancelled for ' + state + ' on ' + dateStr + ' (' + remainingSessions.length + ' session(s) remaining)'
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 2. Admin Updating an Existing Booking Record
    if (action === 'updateBooking') {
      const dateStr = safeString(payload.sessionDate);
      const index = parseInt(payload.index, 10);
      const bData = payload.bookingData;

      if (!dateStr || isNaN(index) || !bData) {
        throw new Error('Invalid update parameters');
      }

      updateBookingInSheet(dateStr, index, bData, state);

      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        message: 'Booking record updated successfully'
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 3. Admin Deleting a Booking Record
    if (action === 'deleteBooking') {
      const dateStr = safeString(payload.sessionDate);
      const index = parseInt(payload.index, 10);

      if (!dateStr || isNaN(index)) {
        throw new Error('Invalid delete parameters');
      }

      deleteBookingFromSheet(dateStr, index, state);

      return ContentService.createTextOutput(JSON.stringify({
        status: 'success',
        message: 'Booking deleted successfully'
      })).setMimeType(ContentService.MimeType.JSON);
    }

    // 4. Create New Booking (SPOC or Teacher)
    const sessionDate    = safeString(payload.sessionDate);
    const registrantType = safeString(payload.registrantType || 'SPOC');
    const spocName       = safeString(payload.spocName || payload.name);
    const spocPhone      = safeString(payload.spocPhone || payload.phone);
    const spocEmail      = safeString(payload.spocEmail || payload.email);
    const schoolName     = safeString(payload.schoolName);
    let totalTeachers    = safeString(payload.totalTeachers);

    if (registrantType === 'Teacher') {
      totalTeachers = '1';
    } else if (!totalTeachers) {
      totalTeachers = '1';
    }

    const configsMap = fetchAdminSessionsMap();
    const activeConfig = configsMap[state + '_' + sessionDate] || {};
    if (activeConfig.slotStatus === 'SLOT_FULL' || activeConfig.slotStatus === 'SESSION_COMPLETED') {
      throw new Error('Booking Closed: This slot has been marked as full or completed by the administrator.');
    }

    if (!sessionDate || !spocName || !spocEmail || !schoolName) {
      throw new Error('Invalid submission: Missing required booking details.');
    }

    const sessionName = activeConfig.sessionName || safeString(payload.sessionName) || 'CPD Session';
    const teamsLink = activeConfig.tutorialLink || DEFAULT_TEAMS_MEETING_LINK;

    const sheet = getOrCreateBookingsSheet(state);
    const timestamp = new Date();
    const reminderSent = 'N';

    sheet.appendRow([
      timestamp,       // Col A: Timestamp
      sessionDate,     // Col B: Session Date
      sessionName,     // Col C: Session Name
      spocName,        // Col D: Name
      spocPhone,       // Col E: Phone
      spocEmail,       // Col F: Email
      schoolName,      // Col G: School Name
      totalTeachers,   // Col H: Total Teachers (1 for Teacher)
      reminderSent,    // Col I: Reminder Sent (Y/N)
      teamsLink        // Col J: Teams Link
    ]);

    formatSheetColumns(sheet, 10);

    sendConfirmationEmail({
      sessionName: sessionName,
      registrantType: registrantType,
      spocName: spocName,
      spocEmail: spocEmail,
      schoolName: schoolName,
      sessionDate: sessionDate,
      totalTeachers: totalTeachers,
      teamsLink: teamsLink,
      state: state
    });

    return ContentService.createTextOutput(JSON.stringify({
      status: 'success',
      message: 'Booking scheduled and confirmation email sent.',
      sessionDate: sessionDate,
      sessionName: sessionName
    })).setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({
      status: 'error',
      message: error.toString()
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * Send Immediate Confirmation Email
 */
function sendConfirmationEmail(details) {
  const formattedDate = formatHumanReadableDate(details.sessionDate);
  const sessionTitle = details.sessionName || 'CPD Session';
  const subject = `Confirmed: ${sessionTitle} (${details.state || 'CPD'}) — ${formattedDate}`;

  const htmlBody = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f4f7fa; color: #1e293b; margin: 0; padding: 20px; }
        .card { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 15px rgba(0,0,0,0.08); }
        .header { background: #0A1628; color: #ffffff; padding: 24px; text-align: center; }
        .header h2 { margin: 0; font-size: 22px; color: #E52E06; }
        .header p { margin: 6px 0 0 0; color: #94A3B8; font-size: 13px; text-transform: uppercase; letter-spacing: 1px; }
        .content { padding: 28px; line-height: 1.6; font-size: 15px; }
        .details-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; }
        .btn-container { text-align: center; margin: 30px 0 20px 0; }
        .btn-join { background: #E52E06; color: #FFFFFF; text-decoration: none; padding: 14px 28px; border-radius: 50px; font-weight: 700; display: inline-block; font-size: 16px; box-shadow: 0 4px 12px rgba(229,46,6,0.3); }
        .footer { background: #f1f5f9; padding: 16px; text-align: center; font-size: 13px; color: #64748b; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <h2>${escapeHtml(sessionTitle)} Confirmed</h2>
          <p>AE Skills Professional Development (${escapeHtml(details.state || 'CPD')})</p>
        </div>
        <div class="content">
          <p>Dear <strong>${escapeHtml(details.spocName)}</strong>,</p>
          <p>Thank you for scheduling your school's CPD session with AE Skills! We are pleased to confirm your registration for <strong>${escapeHtml(sessionTitle)}</strong>.</p>
          
          <div class="details-box">
            <div style="font-weight: 600; color: #0A1628; margin-bottom: 10px; font-size: 14px; text-transform: uppercase;">Session Details</div>
            <div><strong>Session Name:</strong> <span style="color: #E52E06; font-weight: 700;">${escapeHtml(sessionTitle)}</span></div>
            <div><strong>School Name:</strong> ${escapeHtml(details.schoolName)}</div>
            <div><strong>Scheduled Date:</strong> ${formattedDate}</div>
            <div><strong>Teachers Attending:</strong> ${escapeHtml(details.totalTeachers)}</div>
          </div>

          <p>Please use the button below to join the virtual Microsoft Teams meeting on your scheduled date:</p>

          <div class="btn-container">
            <a href="${details.teamsLink}" class="btn-join" target="_blank">Join Microsoft Teams Session</a>
          </div>

          <p style="margin-top: 25px;">
            Warm regards,<br>
            <strong>The AE Skills CPD Team</strong>
          </p>
        </div>
        <div class="footer">
          AE Skills CPD Portal &bull; <a href="https://aeskills.github.io/CPD/" style="color: #E52E06;">aeskills.github.io/CPD</a>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    MailApp.sendEmail({
      to: details.spocEmail,
      subject: subject,
      body: `Confirmed: ${sessionTitle} for ${details.schoolName} on ${formattedDate}. Teams Link: ${details.teamsLink}`,
      htmlBody: htmlBody
    });
  } catch (emailErr) {
    Logger.log('Confirmation email note: ' + emailErr.toString());
  }
}

// ═══════════════════════════════════════════════════════════════
// ADMIN SESSIONS SHEET — 7 Columns per State, Multi-Row per Date
// ═══════════════════════════════════════════════════════════════

function isTimeRangeStr(str) {
  if (!str) return false;
  const s = String(str).trim().toUpperCase();
  if (s.indexOf('AM') !== -1 || s.indexOf('PM') !== -1) return true;
  if (/\d{1,2}:\d{2}/.test(s) && (s.indexOf('-') !== -1 || s.indexOf('TO') !== -1)) return true;
  return false;
}

function isUrlStr(str) {
  if (!str) return false;
  const s = String(str).trim().toLowerCase();
  return s.indexOf('http://') === 0 || s.indexOf('https://') === 0;
}

function isStatusStr(str) {
  if (!str) return false;
  const s = String(str).trim().toUpperCase();
  return s === 'SCHEDULE' || s === 'FILLING_FAST' || s === 'SLOT_FULL' || s === 'SESSION_COMPLETED';
}

/**
 * Fetch all admin session configs, grouped by state_date.
 * Multiple rows with the same date for the same state = multiple sessions.
 * Returns: { "GJ_2026-07-31": { sessions: [{...}, {...}], sessionName: "...", ... } }
 */
function fetchAdminSessionsMap() {
  const sheet = setupAdminSessionsLayout();
  const data = sheet.getDataRange().getValues();
  const map = {};

  const stateKeys = ['CR', 'UP', 'GA', 'DL', 'UT', 'GJ'];

  for (let r = 2; r < data.length; r++) {
    const row = data[r];
    for (let sIdx = 0; sIdx < stateKeys.length; sIdx++) {
      const st = stateKeys[sIdx];
      const colOffset = STATE_COL_OFFSETS[st] - 1; // 0-indexed

      let rDate = row[colOffset + 1];
      let v2 = safeString(row[colOffset + 2]);
      let v3 = safeString(row[colOffset + 3]);
      let v4 = safeString(row[colOffset + 4]);
      let v5 = safeString(row[colOffset + 5]);
      let v6 = safeString(row[colOffset + 6]);
      let v7 = safeString(row[colOffset + 7]);

      let organiserName = v2 || 'Surbhi Tyagi';
      let sessionName   = v3;
      let sessionTime   = v4;
      let tutorialLink  = v5;
      let slotStatus    = v6 || 'SCHEDULE';
      let teachersPresent = v7;

      // Auto-detect legacy 7-column shift: v3 is time range OR v4 is URL OR v5 is status
      if (isTimeRangeStr(v3) || isUrlStr(v4) || isStatusStr(v5)) {
        sessionName = v2;
        sessionTime = v3;
        tutorialLink = isUrlStr(v4) ? v4 : (isUrlStr(v5) ? v5 : '');
        slotStatus = isStatusStr(v5) ? v5 : (isStatusStr(v6) ? v6 : 'SCHEDULE');
        teachersPresent = v6;
        organiserName = 'Surbhi Tyagi';
      }

      if (rDate) {
        rDate = formatDateISO(rDate);

        if (rDate && rDate.length >= 10 && (sessionName || organiserName)) {
          const cleanDate = rDate.substring(0, 10);
          const key = st + '_' + cleanDate;

          const sessionObj = {
            id: 's_' + r + '_' + sIdx,
            organiserName: organiserName,
            sessionName: sessionName,
            sessionTime: sessionTime,
            tutorialLink: tutorialLink,
            slotStatus: slotStatus,
            teachersPresent: teachersPresent
          };

          if (!map[key]) {
            // First session for this state+date
            map[key] = {
              sessions: [sessionObj],
              organiserName: organiserName,
              sessionName: sessionName,
              sessionTime: sessionTime,
              tutorialLink: tutorialLink,
              slotStatus: slotStatus,
              teachersPresent: teachersPresent,
              state: st
            };
          } else {
            // Additional session on the same date — append to sessions array
            map[key].sessions.push(sessionObj);
          }
        }
      }
    }
  }

  return map;
}

/**
 * Save multiple sessions for a given date+state (or clear all if sessionsArray is empty).
 * Strategy:
 *   1. Clear all existing cells for this state+date
 *   2. Write one row per remaining session (if any)
 *   3. Compact this state's 8-column block and physically delete completely empty rows
 */
function saveAdminSessionsToSheet(dateStr, sessionsArray, state) {
  const sheet = setupAdminSessionsLayout();
  const st = (state || 'CR').toUpperCase();
  const colOffset = STATE_COL_OFFSETS[st] || 1;
  const timestamp = new Date();
  const safeSessions = Array.isArray(sessionsArray) ? sessionsArray : [];

  // Step 1: Find and clear all existing rows for this state+date
  const data = sheet.getDataRange().getValues();
  const clearedRows = [];

  for (let r = 2; r < data.length; r++) {
    let rDate = data[r][colOffset]; // 0-indexed: date col = colOffset (1-indexed colOffset + 1)
    if (rDate) {
      rDate = formatDateISO(rDate);
      if (rDate && rDate.substring(0, 10) === dateStr) {
        // Clear this state's 8 columns in this row (don't delete the whole row yet — other states may use it)
        sheet.getRange(r + 1, colOffset, 1, COLS_PER_STATE).clearContent();
        clearedRows.push(r + 1);
      }
    }
  }

  // Step 2: Write each remaining session into its own row
  for (let i = 0; i < safeSessions.length; i++) {
    const sess = safeSessions[i];
    const sOrg    = safeString(sess.organiserName) || 'Surbhi Tyagi';
    const sName   = safeString(sess.sessionName) || 'CPD Session';
    const sTime   = safeString(sess.sessionTime) || '';
    const sLink   = safeString(sess.tutorialLink) || '';
    const sStatus = safeString(sess.slotStatus) || 'SCHEDULE';
    const sTeach  = safeString(sess.teachersPresent) || '';

    let targetRow = -1;

    // Reuse a previously cleared row if available
    if (i < clearedRows.length) {
      targetRow = clearedRows[i];
    } else {
      // Find next empty row for this state
      const freshData = sheet.getDataRange().getValues();
      for (let r = 2; r < freshData.length; r++) {
        let rDate = freshData[r][colOffset];
        if (!rDate || safeString(rDate) === '') {
          targetRow = r + 1;
          break;
        }
      }
      // No empty row found, append at end
      if (targetRow === -1) {
        targetRow = Math.max(sheet.getLastRow() + 1, 3);
      }
    }

    // Write 8 columns: Timestamp | Date | Organiser Name | Name | Time | Link | Status | Teachers
    sheet.getRange(targetRow, colOffset, 1, COLS_PER_STATE).setValues([[
      timestamp, dateStr, sOrg, sName, sTime, sLink, sStatus, sTeach
    ]]);
  }

  // Step 3: If sessions were removed/cancelled, compact this state's columns and delete any fully empty rows
  if (clearedRows.length > safeSessions.length) {
    compactStateColumnsAndPruneEmptyRows(sheet, colOffset);
  }

  formatSheetColumns(sheet, TOTAL_ADMIN_COLS);
}

/**
 * Shifts non-empty entries in a state's 8-column block upward so there are no blank gaps,
 * then deletes any rows (Row 3+) that are completely empty across all states.
 */
function compactStateColumnsAndPruneEmptyRows(sheet, colOffset) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 3) return;

  const numDataRows = lastRow - 2;
  const stateRange = sheet.getRange(3, colOffset, numDataRows, COLS_PER_STATE);
  const stateValues = stateRange.getValues();

  const nonEmptyRows = [];
  for (let i = 0; i < stateValues.length; i++) {
    const row = stateValues[i];
    const hasContent = row.some(cell => cell !== '' && cell !== null && cell !== undefined);
    if (hasContent) {
      nonEmptyRows.push(row);
    }
  }

  // Build compacted block with empty trailing rows for this state only
  const compacted = [];
  for (let i = 0; i < numDataRows; i++) {
    if (i < nonEmptyRows.length) {
      compacted.push(nonEmptyRows[i]);
    } else {
      compacted.push(['', '', '', '', '', '', '', '']);
    }
  }
  stateRange.setValues(compacted);

  // Scan bottom-up and physically delete any row (Row 3+) that is completely empty across all 6 states
  const allData = sheet.getRange(3, 1, numDataRows, TOTAL_ADMIN_COLS).getValues();
  for (let r = allData.length - 1; r >= 0; r--) {
    const isCompletelyEmpty = allData[r].every(cell => cell === '' || cell === null || cell === undefined);
    if (isCompletelyEmpty) {
      try {
        sheet.deleteRow(r + 3);
      } catch (e) {
        Logger.log('Row prune note at row ' + (r + 3) + ': ' + e.toString());
      }
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// BOOKINGS — Per-State Booking Sheets
// ═══════════════════════════════════════════════════════════════

function updateBookingInSheet(dateStr, index, bData, state) {
  const sheet = getOrCreateBookingsSheet(state);
  const data = sheet.getDataRange().getValues();
  let matchCount = 0;
  const is11Col = data.length > 0 && safeString(data[0][1]) === 'Type';

  for (let i = 1; i < data.length; i++) {
    let rDate = is11Col ? data[i][2] : data[i][1];
    if (rDate) {
      rDate = formatDateISO(rDate);
      if (rDate && rDate.substring(0, 10) === dateStr) {
        if (matchCount === index) {
          const tTeachers = bData.totalTeachers || '1';

          if (is11Col) {
            sheet.getRange(i + 1, 5).setValue(bData.spocName);
            sheet.getRange(i + 1, 6).setValue(bData.spocPhone);
            sheet.getRange(i + 1, 7).setValue(bData.spocEmail);
            sheet.getRange(i + 1, 8).setValue(bData.schoolName);
            sheet.getRange(i + 1, 9).setValue(tTeachers);
          } else {
            sheet.getRange(i + 1, 4).setValue(bData.spocName);
            sheet.getRange(i + 1, 5).setValue(bData.spocPhone);
            sheet.getRange(i + 1, 6).setValue(bData.spocEmail);
            sheet.getRange(i + 1, 7).setValue(bData.schoolName);
            sheet.getRange(i + 1, 8).setValue(tTeachers);
          }
          break;
        }
        matchCount++;
      }
    }
  }
}

function deleteBookingFromSheet(dateStr, index, state) {
  const sheet = getOrCreateBookingsSheet(state);
  const data = sheet.getDataRange().getValues();
  let matchCount = 0;
  const is11Col = data.length > 0 && safeString(data[0][1]) === 'Type';

  for (let i = 1; i < data.length; i++) {
    let rDate = is11Col ? data[i][2] : data[i][1];
    if (rDate) {
      rDate = formatDateISO(rDate);
      if (rDate && rDate.substring(0, 10) === dateStr) {
        if (matchCount === index) {
          sheet.deleteRow(i + 1);
          break;
        }
        matchCount++;
      }
    }
  }
}

/**
 * Per-State Bookings Map Parser
 */
function fetchBookingsMap(includeAdminDetails) {
  const states = ['CR', 'UP', 'GA', 'DL', 'UT', 'GJ'];
  const map = {};

  states.forEach(st => {
    const sheet = getOrCreateBookingsSheet(st);
    const data = sheet.getDataRange().getValues();
    const is11Col = data.length > 0 && safeString(data[0][1]) === 'Type';

    for (let i = 1; i < data.length; i++) {
      const row = data[i];
      let rowDate = is11Col ? row[2] : row[1];

      if (rowDate) {
        rowDate = formatDateISO(rowDate);

        if (rowDate && rowDate.length >= 10) {
          const cleanDate = rowDate.substring(0, 10);
          let sessionName   = is11Col ? safeString(row[3]) : safeString(row[2]);
          let spocName      = is11Col ? safeString(row[4]) : safeString(row[3]);
          let spocPhone     = is11Col ? safeString(row[5]) : safeString(row[4]);
          let spocEmail     = is11Col ? safeString(row[6]) : safeString(row[5]);
          let schoolName    = is11Col ? safeString(row[7]) : safeString(row[6]);
          let totalTeachers = is11Col ? safeString(row[8]) : safeString(row[7]);

          if (!schoolName) schoolName = 'Registered School';
          if (!spocName || spocName === 'undefined') spocName = schoolName;

          const dateKey = st + '_' + cleanDate;
          if (!map[dateKey]) map[dateKey] = [];

          const bItem = {
            sessionName: sessionName || 'CPD Session',
            registrantType: 'Teacher',
            spocName: spocName,
            spocPhone: spocPhone,
            spocEmail: spocEmail,
            schoolName: schoolName,
            totalTeachers: totalTeachers || '1',
            state: st
          };

          map[dateKey].push(bItem);
        }
      }
    }
  });

  return map;
}

// ═══════════════════════════════════════════════════════════════
// SHEET SETUP & MIGRATION
// ═══════════════════════════════════════════════════════════════

/**
 * Get or Create Per-State Bookings Sheet (Standard 10-column layout)
 */
function getOrCreateBookingsSheet(state) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const st = (state || 'CR').toUpperCase();
  const tabName = STATE_TAB_MAP[st] || `CPD Bookings (${st})`;

  let sheet = ss.getSheetByName(tabName);
  
  const subHeaders = [
    'Timestamp',
    'Session Date',
    'Session Name',
    'Name',
    'Phone',
    'Email',
    'School Name',
    'Total Teachers',
    'Reminder Sent',
    'Teams Link'
  ];

  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    sheet.appendRow(subHeaders);
    formatSheetColumns(sheet, 10);
  }

  return sheet;
}

/**
 * Get or Create Admin Sessions Sheet with 7-column-per-state layout (42 columns total)
 */
function setupAdminSessionsLayout() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_ADMIN_TAB_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_ADMIN_TAB_NAME);
  }

  // Ensure sheet has at least 48 columns
  const maxCols = sheet.getMaxColumns();
  if (maxCols < TOTAL_ADMIN_COLS) {
    sheet.insertColumnsAfter(maxCols, TOTAL_ADMIN_COLS - maxCols);
  }

  // Check if headers need upgrade by looking for "Organiser Name" in the 3rd column
  const col3Val = safeString(sheet.getRange(2, 3).getValue());
  const needsHeaderUpdate = (sheet.getLastRow() < 2) || (col3Val !== 'Organiser Name');

  if (needsHeaderUpdate) {
    runHeaderUpgrade();
    migrateAdminSessionsSheetTo8Cols();
  }

  return sheet;
}

/**
 * Upgrade headers to 8-column-per-state layout (48 columns total)
 * Run this directly in Apps Script Editor if you need to manually upgrade.
 *
 * Layout per state (8 cols):
 *   Timestamp | Session Date | Organiser Name | Session Name | Session Time | Tutorial Link | Slot Status | Total Teacher Present in Session
 */
function runHeaderUpgrade() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_ADMIN_TAB_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_ADMIN_TAB_NAME);
  }

  // Ensure 48 columns
  const maxCols = sheet.getMaxColumns();
  if (maxCols < TOTAL_ADMIN_COLS) {
    sheet.insertColumnsAfter(maxCols, TOTAL_ADMIN_COLS - maxCols);
  }

  // Unmerge previous headers in Row 1
  try {
    sheet.getRange(1, 1, 1, Math.max(maxCols, TOTAL_ADMIN_COLS)).breakApart();
  } catch (e) {}

  const stateDisplayNames = ['Chain/Retail', 'UP', 'Goa', 'Delhi', 'Uttarakhand', 'Gujarat'];
  const subHeaders = [];
  for (let i = 0; i < 6; i++) {
    subHeaders.push('Timestamp', 'Session Date', 'Organiser Name', 'Session Name', 'Session Time', 'Tutorial Link', 'Slot Status', 'Total Teacher Present in Session');
  }

  // Merge 8 columns per state in Row 1
  for (let i = 0; i < 6; i++) {
    const startCol = i * COLS_PER_STATE + 1;
    const range = sheet.getRange(1, startCol, 1, COLS_PER_STATE);
    try { range.merge(); } catch (e) {}
    range.setValue(stateDisplayNames[i]);
    range.setBackground('#DC2626');
    range.setFontColor('#FFFFFF');
    range.setFontWeight('bold');
    range.setFontSize(11);
    range.setHorizontalAlignment('center');
  }

  // Write Row 2 Subheaders
  const row2Range = sheet.getRange(2, 1, 1, TOTAL_ADMIN_COLS);
  row2Range.setValues([subHeaders]);
  row2Range.setBackground('#0F172A');
  row2Range.setFontColor('#00D2C4');
  row2Range.setFontWeight('bold');
  row2Range.setFontSize(9);
  row2Range.setHorizontalAlignment('center');

  formatSheetColumns(sheet, TOTAL_ADMIN_COLS);
}

function formatSheetColumns(sheet, totalCols) {
  try {
    for (let c = 1; c <= totalCols; c++) {
      sheet.autoResizeColumn(c);
    }
  } catch (e) {
    Logger.log('Formatting note: ' + e.toString());
  }
}

// ═══════════════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════════════

/**
 * Strict Timezone-Aware ISO Date Formatter
 */
function formatDateISO(dateObj) {
  if (!dateObj) return '';
  if (typeof dateObj === 'string') return dateObj.trim().split('T')[0];
  try {
    const tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || "Asia/Kolkata";
    return Utilities.formatDate(dateObj, tz, "yyyy-MM-dd");
  } catch (e) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

function formatHumanReadableDate(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length < 3) return dateStr;
  
  const dateObj = new Date(parts[0], parts[1] - 1, parts[2]);
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  
  return `${days[dateObj.getDay()]}, ${dateObj.getDate()} ${months[dateObj.getMonth()]} ${dateObj.getFullYear()}`;
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function safeString(val) {
  if (val === undefined || val === null || val === 'undefined' || val === 'null') return '';
  return String(val).trim();
}

/**
 * Automated Migration Helper: Converts 11-column sheets to 10-column schema
 * and renames legacy tabs.
 */
function autoMigrateSheetSchema() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  // 1. Rename old RJ/UT tab to "CPD Bookings (Uttarakhand)"
  try {
    const oldRjSheet = ss.getSheetByName('CPD Bookings (RJ)');
    const targetUtSheet = ss.getSheetByName('CPD Bookings (Uttarakhand)');
    if (oldRjSheet && !targetUtSheet) {
      oldRjSheet.setName('CPD Bookings (Uttarakhand)');
    }
    const oldUtSheet = ss.getSheetByName('CPD Bookings (UT)');
    if (oldUtSheet && !ss.getSheetByName('CPD Bookings (Uttarakhand)')) {
      oldUtSheet.setName('CPD Bookings (Uttarakhand)');
    }
  } catch (e) {}

  // 2. Clean up Type column across all booking sheets if present
  const bookingTabNames = [
    'CPD Bookings (Chain/Retail)',
    'CPD Bookings (UP)',
    'CPD Bookings (GA)',
    'CPD Bookings (DL)',
    'CPD Bookings (Uttarakhand)',
    'CPD Bookings (GJ)'
  ];

  const subHeaders = [
    ['Timestamp', 'Session Date', 'Session Name', 'Name', 'Phone', 'Email', 'School Name', 'Total Teachers', 'Reminder Sent', 'Teams Link']
  ];

  bookingTabNames.forEach(tabName => {
    try {
      const sheet = ss.getSheetByName(tabName);
      if (sheet && sheet.getLastColumn() >= 2) {
        const col2Header = safeString(sheet.getRange(1, 2).getValue());
        if (col2Header === 'Type') {
          sheet.deleteColumn(2);
          sheet.getRange(1, 1, 1, 10).setValues(subHeaders);
          sheet.getRange(1, 1, 1, 10).setBackground('#0F172A').setFontColor('#00D2C4').setFontWeight('bold');
          formatSheetColumns(sheet, 10);
        }
      }
    } catch (err) {
      Logger.log('Auto migration note for ' + tabName + ': ' + err.toString());
    }
  });
}

/**
 * Standalone Migration: Automatically shifts existing 7-column rows in Admin Sessions sheet into clean 8-column layout.
 */
function migrateAdminSessionsSheetTo8Cols() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_ADMIN_TAB_NAME);
  if (!sheet) return;

  setupAdminSessionsLayout();

  const data = sheet.getDataRange().getValues();
  const stateKeys = ['CR', 'UP', 'GA', 'DL', 'UT', 'GJ'];

  for (let r = 2; r < data.length; r++) {
    const row = data[r];
    for (let sIdx = 0; sIdx < stateKeys.length; sIdx++) {
      const st = stateKeys[sIdx];
      const colOffset = STATE_COL_OFFSETS[st]; // 1-indexed

      let rDate = row[colOffset];
      let v2 = safeString(row[colOffset + 1]);
      let v3 = safeString(row[colOffset + 2]);
      let v4 = safeString(row[colOffset + 3]);
      let v5 = safeString(row[colOffset + 4]);
      let v6 = safeString(row[colOffset + 5]);

      if (rDate && (isTimeRangeStr(v3) || isUrlStr(v4) || isStatusStr(v5))) {
        const actualName = v2;
        const actualTime = v3;
        const actualLink = isUrlStr(v4) ? v4 : (isUrlStr(v5) ? v5 : '');
        const actualStatus = isStatusStr(v5) ? v5 : (isStatusStr(v6) ? v6 : 'SCHEDULE');
        const actualTeachers = v6;

        sheet.getRange(r + 1, colOffset + 2).setValue('Surbhi Tyagi');
        sheet.getRange(r + 1, colOffset + 3).setValue(actualName);
        sheet.getRange(r + 1, colOffset + 4).setValue(actualTime);
        sheet.getRange(r + 1, colOffset + 5).setValue(actualLink);
        sheet.getRange(r + 1, colOffset + 6).setValue(actualStatus);
        sheet.getRange(r + 1, colOffset + 7).setValue(actualTeachers);
      }
    }
  }
}

/**
 * Standalone Menu Function: Run directly in Apps Script Editor to upgrade everything.
 */
function runAutoMigration() {
  autoMigrateSheetSchema();
  setupAdminSessionsLayout();
  migrateAdminSessionsSheetTo8Cols();
  Logger.log('Migration completed successfully. Admin Sessions upgraded and existing data converted to 8-column layout with Surbhi Tyagi as default organiser.');
}
