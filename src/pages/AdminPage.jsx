import React, { useState, useEffect, useRef } from 'react';
import Header from '../components/Header';
import AdminLoginModal from '../components/AdminLoginModal';
import AdminConfigModal, { normalizeSessions, getSessionEffectiveStatus } from '../components/AdminConfigModal';
import AdminViewBookingsModal from '../components/AdminViewBookingsModal';
import AdminEditBookingModal from '../components/AdminEditBookingModal';
import { WEEKDAY_OPTIONS, MONTH_NAMES, formatDateKey, mergeSessionsForDate } from '../utils/sessionUtils';
import { fetchAdminDataFromBackend, postToBackend, broadcastLiveSync, subscribeLiveSync } from '../services/api';
import { Plus, Repeat, CheckCircle2, X } from 'lucide-react';

const STATE_LABELS = {
  CR: 'Chain/Retail',
  UP: 'Uttar Pradesh',
  GA: 'Goa',
  DL: 'Delhi',
  UT: 'Uttarakhand',
  GJ: 'Gujarat'
};

export default function AdminPage() {
  const [isLoggedIn, setIsLoggedIn] = useState(() => {
    return sessionStorage.getItem('cpd_admin_logged_in') === 'true';
  });

  const [currentAdminState, setCurrentAdminState] = useState('CR');
  const [currentDate, setCurrentDate] = useState(new Date());

  const [adminSessionConfigs, setAdminSessionConfigs] = useState(() => {
    return JSON.parse(localStorage.getItem('cpd_admin_session_configs') || '{}');
  });
  const [adminBookings, setAdminBookings] = useState(() => {
    return JSON.parse(localStorage.getItem('cpd_admin_bookings') || '{}');
  });

  // Modal States
  // configModal: null | { mode: 'single', dateStr } | { mode: 'weekly', initialWeekday }
  const [configModal, setConfigModal] = useState(null);
  const [viewBookingsDate, setViewBookingsDate] = useState(null);
  const [editBookingData, setEditBookingData] = useState(null);
  const [toastMessage, setToastMessage] = useState(null);

  const isSavingRef = useRef(false);
  const toastTimerRef = useRef(null);

  const showToast = (msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 5500);
  };

  const loadData = async () => {
    if (isSavingRef.current) return;
    const data = await fetchAdminDataFromBackend();
    if (data && !isSavingRef.current) {
      const sConfigs = data.sessionConfigs || {};
      const sBookings = data.bookings || {};
      setAdminSessionConfigs(sConfigs);
      setAdminBookings(sBookings);
      localStorage.setItem('cpd_admin_session_configs', JSON.stringify(sConfigs));
      localStorage.setItem('cpd_admin_bookings', JSON.stringify(sBookings));
    }
  };

  useEffect(() => {
    document.title = 'CPD Admin';
    loadData();

    const interval = setInterval(loadData, 4000);
    const unsubscribe = subscribeLiveSync(() => {
      if (isSavingRef.current) return;
      setAdminSessionConfigs(JSON.parse(localStorage.getItem('cpd_admin_session_configs') || '{}'));
      setAdminBookings(JSON.parse(localStorage.getItem('cpd_admin_bookings') || '{}'));
    });

    return () => {
      clearInterval(interval);
      unsubscribe();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleLogout = () => {
    sessionStorage.removeItem('cpd_admin_logged_in');
    setIsLoggedIn(false);
  };

  const handleSaveConfig = async (data) => {
    const { dateStr, state, sessions, organiserName, sessionName, sessionTime, tutorialLink, slotStatus, teachersPresent } = data;
    const stKey = state + '_' + dateStr;

    const newConfig = {
      sessions: sessions || [],
      organiserName: organiserName || '',
      sessionName: sessionName || '',
      sessionTime: sessionTime || '',
      tutorialLink: tutorialLink || '',
      slotStatus: slotStatus || 'SCHEDULE',
      teachersPresent: teachersPresent || '',
      state: state
    };

    isSavingRef.current = true;
    try {
      setAdminSessionConfigs(prev => {
        const next = { ...prev, [stKey]: newConfig };
        localStorage.setItem('cpd_admin_session_configs', JSON.stringify(next));
        return next;
      });

      broadcastLiveSync({ action: 'config_saved', dateStr, config: newConfig });

      await postToBackend({
        action: 'saveSessionConfig',
        sessionDate: dateStr,
        state: state,
        sessions: JSON.stringify(sessions || []),
        organiserName: organiserName,
        sessionName: sessionName,
        sessionTime: sessionTime,
        tutorialLink: tutorialLink,
        slotStatus: slotStatus,
        teachersPresent: teachersPresent
      });
    } finally {
      isSavingRef.current = false;
    }

    loadData();
  };

  const handleCancelSession = async ({ dateStr, state, remainingSessions, cancelledSessionName }) => {
    const stKey = state + '_' + dateStr;
    const safeRemaining = Array.isArray(remainingSessions) ? remainingSessions : [];

    isSavingRef.current = true;
    try {
      if (safeRemaining.length === 0) {
        setAdminSessionConfigs(prev => {
          const next = { ...prev };
          delete next[stKey];
          delete next[dateStr];
          localStorage.setItem('cpd_admin_session_configs', JSON.stringify(next));
          return next;
        });

        broadcastLiveSync({ action: 'session_cancelled', dateStr, state });

        await postToBackend({
          action: 'cancelSession',
          sessionDate: dateStr,
          state: state,
          sessions: JSON.stringify([])
        });
      } else {
        const primary = safeRemaining[0];
        const updatedConfig = {
          sessions: safeRemaining,
          organiserName: primary.organiserName || 'Surbhi Tyagi',
          sessionName: primary.sessionName || 'CPD Session',
          sessionTime: primary.sessionTime || '',
          tutorialLink: primary.tutorialLink || '',
          slotStatus: primary.slotStatus || 'SCHEDULE',
          teachersPresent: primary.teachersPresent || '',
          state: state
        };

        setAdminSessionConfigs(prev => {
          const next = { ...prev, [stKey]: updatedConfig };
          delete next[dateStr];
          localStorage.setItem('cpd_admin_session_configs', JSON.stringify(next));
          return next;
        });

        broadcastLiveSync({ action: 'config_saved', dateStr, config: updatedConfig });

        await postToBackend({
          action: 'saveSessionConfig',
          sessionDate: dateStr,
          state: state,
          sessions: JSON.stringify(safeRemaining),
          organiserName: updatedConfig.organiserName,
          sessionName: updatedConfig.sessionName,
          sessionTime: updatedConfig.sessionTime,
          tutorialLink: updatedConfig.tutorialLink,
          slotStatus: updatedConfig.slotStatus,
          teachersPresent: updatedConfig.teachersPresent
        });
      }

      showToast(
        `Cancelled "${cancelledSessionName || 'CPD Session'}" on ${dateStr} (${STATE_LABELS[state] || state}) — removed from calendar & Google Sheet.`
      );
    } finally {
      isSavingRef.current = false;
    }

    loadData();
  };

  const handleSaveBulkConfigs = async (bulkData, onProgress) => {
    const { targetDates, state, sessions, conflictMode, year: targetY, month: targetM, weekdays } = bulkData;
    if (!Array.isArray(targetDates) || targetDates.length === 0) return;

    isSavingRef.current = true;
    try {
      const preparedEntries = targetDates.map((dStr) => {
        const stKey = `${state}_${dStr}`;
        const existingCfg = adminSessionConfigs[stKey] || null;
        const mergedSessions = mergeSessionsForDate(existingCfg, sessions, conflictMode, dStr);
        const primary = mergedSessions[0] || {};
        const configObj = {
          sessions: mergedSessions,
          organiserName: primary.organiserName || 'Surbhi Tyagi',
          sessionName: primary.sessionName || 'CPD Session',
          sessionTime: primary.sessionTime || '',
          tutorialLink: primary.tutorialLink || '',
          slotStatus: primary.slotStatus || 'SCHEDULE',
          teachersPresent: primary.teachersPresent || '',
          state: state
        };
        return { dateStr: dStr, stKey, configObj };
      });

      // Optimistic local state update across all target dates immediately
      setAdminSessionConfigs(prev => {
        const next = { ...prev };
        preparedEntries.forEach(({ stKey, configObj }) => {
          next[stKey] = configObj;
        });
        localStorage.setItem('cpd_admin_session_configs', JSON.stringify(next));
        return next;
      });

      broadcastLiveSync({ action: 'bulk_config_saved', state, count: preparedEntries.length });

      // Persist sequentially to Google Apps Script to avoid spreadsheet row-write collisions
      for (let i = 0; i < preparedEntries.length; i++) {
        const { dateStr, configObj } = preparedEntries[i];
        if (onProgress) onProgress(i + 1, preparedEntries.length);

        await postToBackend({
          action: 'saveSessionConfig',
          sessionDate: dateStr,
          state: state,
          sessions: JSON.stringify(configObj.sessions),
          organiserName: configObj.organiserName,
          sessionName: configObj.sessionName,
          sessionTime: configObj.sessionTime,
          tutorialLink: configObj.tutorialLink,
          slotStatus: configObj.slotStatus,
          teachersPresent: configObj.teachersPresent
        });
      }

      // Navigate calendar to the target month if user scheduled into another month
      if (targetY !== currentDate.getFullYear() || targetM !== currentDate.getMonth()) {
        setCurrentDate(new Date(targetY, targetM, 1));
      }

      const dayNames = (weekdays || [])
        .slice()
        .sort((a, b) => a - b)
        .map(w => WEEKDAY_OPTIONS[w]?.short)
        .filter(Boolean)
        .join(', ');
      const titleLabel = sessions[0]?.sessionName?.trim() || 'CPD Session';
      showToast(
        `Scheduled "${titleLabel}" across ${preparedEntries.length} date${preparedEntries.length === 1 ? '' : 's'} (Every ${dayNames} in ${MONTH_NAMES[targetM]} ${targetY}) for ${STATE_LABELS[state] || state}.`
      );
    } finally {
      isSavingRef.current = false;
    }

    loadData();
  };

  const handleUpdateTeachersPresent = async (dateStr, teachersPresentVal) => {
    const stKey = currentAdminState + '_' + dateStr;
    const existing = adminSessionConfigs[stKey] || {};
    const existingNorm = normalizeSessions(existing);
    const updatedSessions = existingNorm.map(s => ({ ...s, teachersPresent: teachersPresentVal }));

    const updatedConfig = {
      ...existing,
      sessions: updatedSessions,
      sessionName: existing.sessionName || 'CPD Session',
      sessionTime: existing.sessionTime || '',
      tutorialLink: existing.tutorialLink || '',
      slotStatus: existing.slotStatus || 'SCHEDULE',
      teachersPresent: teachersPresentVal,
      state: currentAdminState
    };

    isSavingRef.current = true;
    try {
      setAdminSessionConfigs(prev => {
        const next = { ...prev, [stKey]: updatedConfig };
        localStorage.setItem('cpd_admin_session_configs', JSON.stringify(next));
        return next;
      });

      broadcastLiveSync({ action: 'config_saved', dateStr, config: updatedConfig });

      await postToBackend({
        action: 'saveSessionConfig',
        sessionDate: dateStr,
        state: currentAdminState,
        sessions: JSON.stringify(updatedSessions),
        organiserName: updatedConfig.organiserName || updatedSessions[0]?.organiserName || 'Surbhi Tyagi',
        sessionName: updatedConfig.sessionName,
        sessionTime: updatedConfig.sessionTime,
        tutorialLink: updatedConfig.tutorialLink,
        slotStatus: updatedConfig.slotStatus,
        teachersPresent: teachersPresentVal
      });
    } finally {
      isSavingRef.current = false;
    }

    loadData();
  };

  const handleSaveEditBooking = async (dateStr, index, bData) => {
    const stKey = currentAdminState !== 'ALL' ? (currentAdminState + '_' + dateStr) : dateStr;

    setAdminBookings(prev => {
      const next = { ...prev };
      if (next[stKey] && next[stKey][index]) {
        next[stKey][index] = { ...next[stKey][index], ...bData };
      }
      if (next[dateStr] && next[dateStr][index]) {
        next[dateStr][index] = { ...next[dateStr][index], ...bData };
      }
      localStorage.setItem('cpd_admin_bookings', JSON.stringify(next));
      return next;
    });

    broadcastLiveSync({ action: 'booking_updated', dateStr });

    await postToBackend({
      action: 'updateBooking',
      sessionDate: dateStr,
      state: currentAdminState !== 'ALL' ? currentAdminState : 'CR',
      index: index,
      bookingData: bData
    });

    loadData();
  };

  const handleDeleteBooking = async (dateStr, index) => {
    if (!window.confirm('Are you sure you want to delete this school booking?')) return;

    const stKey = currentAdminState !== 'ALL' ? (currentAdminState + '_' + dateStr) : dateStr;

    setAdminBookings(prev => {
      const next = { ...prev };
      if (next[stKey]) next[stKey].splice(index, 1);
      if (next[dateStr]) next[dateStr].splice(index, 1);
      localStorage.setItem('cpd_admin_bookings', JSON.stringify(next));
      return next;
    });

    broadcastLiveSync({ action: 'booking_deleted', dateStr });

    await postToBackend({
      action: 'deleteBooking',
      sessionDate: dateStr,
      state: currentAdminState !== 'ALL' ? currentAdminState : 'CR',
      index: index
    });

    loadData();
  };

  // Render Grid
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const firstDayIndex = new Date(year, month, 1).getDay();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const prevMonthTotalDays = new Date(year, month, 0).getDate();

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const prevMonthDays = [];
  for (let i = firstDayIndex - 1; i >= 0; i--) {
    prevMonthDays.push(prevMonthTotalDays - i);
  }

  const currentMonthDays = [];
  for (let day = 1; day <= totalDays; day++) {
    const cellDate = new Date(year, month, day);
    cellDate.setHours(0, 0, 0, 0);
    const dateStr = formatDateKey(year, month + 1, day);
    const isToday = cellDate.getTime() === today.getTime();

    const stKey = currentAdminState + '_' + dateStr;
    const config = adminSessionConfigs[stKey] || {};
    const bookingsList = adminBookings[stKey] || [];

    const totalTeachers = bookingsList.reduce((acc, b) => acc + (parseInt(b.totalTeachers, 10) || 1), 0);

    currentMonthDays.push({
      day,
      dateStr,
      isToday,
      config,
      bookingsList,
      totalTeachers
    });
  }

  const totalCellsRendered = firstDayIndex + totalDays;
  const nextDaysNeeded = (totalCellsRendered > 35 ? 42 : 35) - totalCellsRendered;
  const nextMonthDays = [];
  for (let j = 1; j <= nextDaysNeeded; j++) {
    nextMonthDays.push(j);
  }

  const getExistingConfigForModal = (dateStr) => {
    if (!dateStr) return null;
    return adminSessionConfigs[currentAdminState + '_' + dateStr] || null;
  };

  const getBookingsListForModal = (dateStr) => {
    return adminBookings[currentAdminState + '_' + dateStr] || [];
  };

  return (
    <>
      <AdminLoginModal isOpen={!isLoggedIn} onLoginSuccess={() => setIsLoggedIn(true)} />

      <Header isAdmin={true} onLogout={handleLogout} />

      <main>
        {/* Dedicated Standalone State Selector Control Section */}
        <section style={{
          margin: '1.5rem 0 1.75rem 0',
          background: 'linear-gradient(135deg, #FFFFFF 0%, #F8FAFC 100%)',
          border: '2px solid #CBD5E1', borderRadius: '20px',
          padding: '1.35rem 1.75rem',
          boxShadow: '0 8px 30px rgba(15, 23, 42, 0.08)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          flexWrap: 'wrap', gap: '1.25rem'
        }}>
          <div>
            <div style={{
              fontSize: '0.8rem', fontWeight: 800, color: '#E52E06',
              textTransform: 'uppercase', letterSpacing: '0.08em',
              display: 'flex', alignItems: 'center', gap: '0.4rem'
            }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#E52E06', display: 'inline-block', boxShadow: '0 0 8px #E52E06' }}></span>
              STATE DASHBOARD CONTROLLER
            </div>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#0F172A', margin: '0.25rem 0 0 0' }}>
              Select Active State Calendar
            </h3>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            {[
              { code: 'CR', name: 'Chain/Retail' },
              { code: 'UP', name: 'Uttar Pradesh' },
              { code: 'GA', name: 'Goa' },
              { code: 'DL', name: 'Delhi' },
              { code: 'UT', name: 'Uttarakhand' },
              { code: 'GJ', name: 'Gujarat' }
            ].map(st => (
              <button
                key={st.code}
                type="button"
                className={`state-capsule-btn ${currentAdminState === st.code ? 'active' : ''}`}
                onClick={() => setCurrentAdminState(st.code)}
              >
                {currentAdminState === st.code && <span className="active-dot"></span>}
                {st.name}
              </button>
            ))}
          </div>
        </section>

        {/* Toolbar */}
        <div className="calendar-toolbar">
          <div className="current-month-display">
            <h2 className="month-title">{MONTH_NAMES[month]} {year}</h2>
            <div className="nav-buttons">
              <button className="btn-nav" onClick={() => setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))} title="Previous Month">&lt;</button>
              <button className="btn-today" onClick={() => setCurrentDate(new Date())}>Today</button>
              <button className="btn-nav" onClick={() => setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))} title="Next Month">&gt;</button>
            </div>
          </div>

          <button
            type="button"
            className="btn-weekly-schedule"
            onClick={() => setConfigModal({ mode: 'weekly', initialWeekday: null })}
            title="Schedule a recurring CPD session for a specific weekday across the entire month"
          >
            <Repeat size={16} />
            <span>Schedule Weekly CPD</span>
          </button>
        </div>

        {/* Calendar Grid */}
        <div className="calendar-container">
          <div className="calendar-weekdays">
            {WEEKDAY_OPTIONS.map(wd => (
              <div
                key={wd.short}
                className="weekday clickable-weekday"
                title={`Click to schedule every ${wd.full} in ${MONTH_NAMES[month]} ${year}`}
                onClick={() => setConfigModal({ mode: 'weekly', initialWeekday: wd.value })}
              >
                <span>{wd.short}</span>
                <Repeat size={11} className="weekday-repeat-hint" />
              </div>
            ))}
          </div>

          <div className="calendar-days">
            {prevMonthDays.map(prevNum => (
              <div key={`prev-${prevNum}`} className="day-cell other-month">
                <div className="day-header">
                  <span className="day-number">{prevNum}</span>
                </div>
              </div>
            ))}

            {currentMonthDays.map(item => {
              const normSessions = normalizeSessions(item.config);

              return (
                <div key={`day-${item.day}`} className={`day-cell ${item.isToday ? 'is-today' : ''}`}>
                  <div className="day-header">
                    <span className="day-number">{item.day}</span>
                    <button
                      type="button"
                      className="btn-add-session"
                      title="Setup CPD Session for this date"
                      onClick={() => setConfigModal({ mode: 'single', dateStr: item.dateStr })}
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  {normSessions.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                      {normSessions.map((sess, sIdx) => {
                        const effStatus = getSessionEffectiveStatus(item.dateStr, sess);
                        const isEnded = effStatus === 'SESSION_COMPLETED';

                        return (
                          <div
                            key={sess.id || sIdx}
                            className="session-title-badge"
                            title={`${sess.sessionName}${sess.sessionTime ? ` (${sess.sessionTime})` : ''} - ${isEnded ? 'Ended' : effStatus}`}
                            onClick={() => setConfigModal({ mode: 'single', dateStr: item.dateStr })}
                            style={{
                              display: 'flex', flexDirection: 'column', gap: '0.15rem',
                              borderLeft: isEnded ? '3px solid #64748B' : effStatus === 'SLOT_FULL' ? '3px solid #DC2626' : effStatus === 'FILLING_FAST' ? '3px solid #D97706' : '3px solid #E52E06',
                              padding: '0.35rem 0.45rem',
                              background: isEnded ? '#F1F5F9' : '#F8FAFC'
                            }}
                          >
                            <div style={{ fontWeight: 800, fontSize: '0.74rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: isEnded ? '#64748B' : '#0F172A' }}>
                              {isEnded ? '⚫' : '🏷️'} {sess.sessionName || 'CPD Session'}
                            </div>
                            {sess.organiserName && (
                              <div style={{ fontSize: '0.67rem', color: isEnded ? '#94A3B8' : '#00897B', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                👤 {sess.organiserName}
                              </div>
                            )}
                            {sess.sessionTime && (
                              <div style={{ fontSize: '0.68rem', color: isEnded ? '#94A3B8' : '#64748B', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.2rem' }}>
                                ⏰ {sess.sessionTime} {isEnded && <span style={{ color: '#475569', fontWeight: 800 }}>(Ended)</span>}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {/* Quick inline + button to add more sessions */}
                      <button
                        type="button"
                        onClick={() => setConfigModal({ mode: 'single', dateStr: item.dateStr })}
                        style={{
                          background: '#FFF1F0', border: '1px dashed #FFC4BC', color: '#E52E06',
                          fontSize: '0.68rem', fontWeight: 800, padding: '0.2rem 0.4rem', borderRadius: '4px',
                          cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.2rem',
                          marginTop: '0.1rem'
                        }}
                      >
                        <Plus size={11} /> Add Session
                      </button>
                    </div>
                  )}

                  {item.totalTeachers > 0 && (
                    <div
                      className="teacher-count-badge"
                      title="Click to view & edit registered school SPOCs"
                      onClick={() => setViewBookingsDate(item.dateStr)}
                    >
                      <span>👥 {item.totalTeachers} Teachers</span>
                      <span>({item.bookingsList.length} Schools)</span>
                    </div>
                  )}
                </div>
              );
            })}

            {nextMonthDays.map(nextNum => (
              <div key={`next-${nextNum}`} className="day-cell other-month">
                <div className="day-header">
                  <span className="day-number">{nextNum}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>

      {/* Success Toast */}
      {toastMessage && (
        <div className="admin-toast" role="status">
          <CheckCircle2 size={20} color="#10B981" style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, lineHeight: 1.4 }}>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            style={{ background: 'transparent', border: 'none', color: '#94A3B8', cursor: 'pointer', padding: '0.15rem', display: 'flex' }}
            title="Dismiss"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Admin Config Modal (Single Date & Weekly Recurring) */}
      {configModal && (
        <AdminConfigModal
          isOpen={Boolean(configModal)}
          mode={configModal.mode}
          dateStr={configModal.dateStr || null}
          initialYear={year}
          initialMonth={month}
          initialWeekday={configModal.initialWeekday ?? null}
          currentAdminState={currentAdminState}
          existingConfig={getExistingConfigForModal(configModal.dateStr)}
          allSessionConfigs={adminSessionConfigs}
          onClose={() => setConfigModal(null)}
          onSave={handleSaveConfig}
          onSaveBulk={handleSaveBulkConfigs}
          onCancelSession={handleCancelSession}
        />
      )}

      {/* Admin View Bookings Modal */}
      {viewBookingsDate && (
        <AdminViewBookingsModal
          isOpen={Boolean(viewBookingsDate)}
          dateStr={viewBookingsDate}
          bookingsList={getBookingsListForModal(viewBookingsDate)}
          sessionConfig={getExistingConfigForModal(viewBookingsDate)}
          onClose={() => setViewBookingsDate(null)}
          onEdit={(dStr, idx, bData) => {
            setEditBookingData({ dateStr: dStr, index: idx, bookingData: bData });
          }}
          onDelete={handleDeleteBooking}
          onUpdateTeachersPresent={handleUpdateTeachersPresent}
        />
      )}

      {/* Admin Edit Booking Modal */}
      {editBookingData && (
        <AdminEditBookingModal
          isOpen={Boolean(editBookingData)}
          dateStr={editBookingData.dateStr}
          bookingIndex={editBookingData.index}
          bookingData={editBookingData.bookingData}
          onClose={() => setEditBookingData(null)}
          onSave={handleSaveEditBooking}
        />
      )}
    </>
  );
}
