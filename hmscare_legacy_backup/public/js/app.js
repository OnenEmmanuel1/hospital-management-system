/**
   HMSCare Frontend Controller
   Provides modal interactions, AJAX API calls, and local calculations.
 */

document.addEventListener('DOMContentLoaded', () => {
  initModals();
  initForms();
  initSearch();
});

/* ==========================================
   Modal Open/Close Controller
   ========================================== */
function initModals() {
  const openTriggers = document.querySelectorAll('[data-open-modal]');
  openTriggers.forEach(btn => {
    btn.addEventListener('click', () => {
      const modalId = btn.getAttribute('data-open-modal');
      openModal(modalId);
    });
  });

  const closeTriggers = document.querySelectorAll('[data-close-modal]');
  closeTriggers.forEach(btn => {
    btn.addEventListener('click', () => {
      const modal = btn.closest('.hms-modal-backdrop');
      if (modal) {
        closeModal(modal.id);
      }
    });
  });

  const backdrops = document.querySelectorAll('.hms-modal-backdrop');
  backdrops.forEach(backdrop => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        closeModal(backdrop.id);
      }
    });
  });
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.add('hms-show');
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.remove('hms-show');
  }
}

/* ==========================================
   Continue Session Prompt Manager
   ========================================== */
function triggerContinueSessionPrompt(message, nextUrl = null) {
  const modal = document.getElementById('hms-continue-session-modal');
  if (modal) {
    document.getElementById('continue-session-message').textContent = message;
    
    const yesBtn = document.getElementById('hms-continue-yes-btn');
    const noBtn = document.getElementById('hms-continue-no-btn');
    
    // Clone and replace to clear old listeners
    const newYes = yesBtn.cloneNode(true);
    const newNo = noBtn.cloneNode(true);
    yesBtn.parentNode.replaceChild(newYes, yesBtn);
    noBtn.parentNode.replaceChild(newNo, noBtn);
    
    newYes.addEventListener('click', () => {
      if (nextUrl) {
        window.location.href = nextUrl;
      } else {
        window.location.reload();
      }
    });
    
    newNo.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/auth/logout', { method: 'POST' });
        if (res.ok) {
          window.location.href = '/login?success=Session ended successfully.';
        }
      } catch (err) {
        window.location.href = '/login';
      }
    });
    
    openModal('hms-continue-session-modal');
  } else {
    // Fallback confirm
    if (confirm(message + '\n\nDo you want to continue your session?')) {
      if (nextUrl) window.location.href = nextUrl;
      else window.location.reload();
    } else {
      fetch('/api/auth/logout', { method: 'POST' }).then(() => {
        window.location.href = '/login';
      });
    }
  }
}

/* ==========================================
   Forms & API Call Handler
   ========================================== */
function initForms() {
  const showNotification = (form, type, message) => {
    let alert = form.querySelector('.hms-form-alert');
    if (!alert) {
      alert = document.createElement('div');
      alert.className = `hms-alert hms-form-alert`;
      form.insertBefore(alert, form.firstChild);
    }
    alert.className = `hms-alert hms-form-alert hms-alert-${type}`;
    alert.textContent = message;
    alert.style.display = 'block';
  };

  // Logout Action
  const logoutBtn = document.getElementById('hms-logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      try {
        const res = await fetch('/api/auth/logout', { method: 'POST' });
        if (res.ok) {
          window.location.href = '/login';
        }
      } catch (err) {
        console.error('Logout error:', err);
      }
    });
  }

  // Staff Creation Form (Admin)
  const addStaffForm = document.getElementById('hms-add-staff-form');
  if (addStaffForm) {
    addStaffForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = addStaffForm.staffName.value;
      const email = addStaffForm.staffEmail.value;
      const password = addStaffForm.staffPassword.value;
      const role = addStaffForm.staffRole.value;

      try {
        const res = await fetch('/api/staff', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password, role })
        });
        const data = await res.json();
        if (!res.ok) {
          showNotification(addStaffForm, 'danger', data.error || 'Failed to create account.');
        } else {
          closeModal('hms-add-staff-modal');
          triggerContinueSessionPrompt('Staff account created successfully.');
        }
      } catch (err) {
        showNotification(addStaffForm, 'danger', 'Server connection failed.');
      }
    });
  }

  // Patient Intake Form
  const registerPatientForm = document.getElementById('hms-register-patient-form');
  if (registerPatientForm) {
    registerPatientForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = registerPatientForm.patName.value;
      const dob = registerPatientForm.patDob.value;
      const gender = registerPatientForm.patGender.value;
      const contact_info = registerPatientForm.patContact.value;
      const address = registerPatientForm.patAddress.value;

      try {
        const res = await fetch('/api/patients', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, dob, gender, contact_info, address })
        });
        const data = await res.json();
        if (!res.ok) {
          showNotification(registerPatientForm, 'danger', data.error || 'Registration failed.');
        } else {
          closeModal('hms-register-patient-modal');
          
          // Ask if they want to book an appointment now (Fig 3.7 flow)
          const bookNow = confirm(`Patient ${name} registered. ID: ${data.patientUniqueId}.\n\nBook an appointment now?`);
          if (bookNow) {
            window.location.href = `/dashboard/appointments?patient_id=${data.patientId}`;
          } else {
            triggerContinueSessionPrompt('Patient registered successfully.');
          }
        }
      } catch (err) {
        showNotification(registerPatientForm, 'danger', 'Server connection failed.');
      }
    });
  }

  // Appointment Booking Form
  const bookAppForm = document.getElementById('hms-book-appointment-form');
  if (bookAppForm) {
    bookAppForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const patient_id = bookAppForm.appPatientId ? bookAppForm.appPatientId.value : null;
      const doctor_id = bookAppForm.appDoctorId.value;
      const scheduled_at = bookAppForm.appScheduledAt.value;

      try {
        const res = await fetch('/api/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ patient_id, doctor_id, scheduled_at })
        });
        const data = await res.json();
        if (res.status === 409 && data.suggestions) {
          // Collision! Show suggestions
          let msg = `${data.error}\n\nSuggested alternative open slots:\n`;
          data.suggestions.forEach((s, idx) => {
            msg += `${idx + 1}. ${new Date(s).toLocaleString()}\n`;
          });
          showNotification(bookAppForm, 'warning', msg);
        } else if (!res.ok) {
          showNotification(bookAppForm, 'danger', data.error || 'Failed to book appointment.');
        } else {
          closeModal('hms-book-appointment-modal');
          
          const bookAnother = confirm(`Appointment scheduled successfully! Queue index is #${data.queue_position}.\n\nBook another appointment?`);
          if (bookAnother) {
            window.location.reload();
          } else {
            triggerContinueSessionPrompt('Appointment scheduling complete.');
          }
        }
      } catch (err) {
        showNotification(bookAppForm, 'danger', 'Server connection failed.');
      }
    });
  }

  // Recalculate Billing Service items
  const addServiceBtn = document.getElementById('hms-add-service-btn');
  const serviceListDiv = document.getElementById('hms-itemized-services');
  if (addServiceBtn && serviceListDiv) {
    addServiceBtn.addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'hms-service-row';
      row.style.display = 'flex';
      row.style.gap = '8px';
      row.style.marginBottom = '8px';
      row.innerHTML = `
        <input type="text" class="hms-input service-desc" placeholder="Service description" required style="flex:2;">
        <input type="number" step="0.01" class="hms-input service-cost" placeholder="Fee ($)" required style="flex:1;">
        <button type="button" class="hms-btn hms-btn-danger remove-service-btn" style="padding:10px;">X</button>
      `;
      serviceListDiv.appendChild(row);

      row.querySelector('.remove-service-btn').addEventListener('click', () => {
        row.remove();
        recalculateTotal();
      });

      row.querySelector('.service-cost').addEventListener('input', recalculateTotal);
    });
  }

  function recalculateTotal() {
    const costs = document.querySelectorAll('.service-cost');
    let total = 0;
    costs.forEach(input => {
      total += parseFloat(input.value) || 0;
    });
    const totalSpan = document.getElementById('hms-invoice-total-display');
    if (totalSpan) {
      totalSpan.textContent = total.toFixed(2);
    }
  }

  // Invoice Generation Form Submission (Payment Gate)
  const billingForm = document.getElementById('hms-generate-billing-form');
  if (billingForm) {
    billingForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const patient_id = billingForm.billPatientId.value;
      const appointment_id = billingForm.billAppointmentId.value;
      
      const serviceRows = document.querySelectorAll('.hms-service-row');
      const services = [];
      serviceRows.forEach(row => {
        const description = row.querySelector('.service-desc').value;
        const cost = parseFloat(row.querySelector('.service-cost').value) || 0;
        services.push({ description, cost });
      });

      // Confirm payment gate selection
      const confirm_payment = confirm('Gate: Has the payment been cleared/confirmed right now? (Yes = PAID, No = OUTSTANDING)');

      try {
        const res = await fetch('/api/billing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ patient_id, appointment_id, services, confirm_payment })
        });
        const data = await res.json();
        if (!res.ok) {
          showNotification(billingForm, 'danger', data.error || 'Failed to generate invoice.');
        } else {
          closeModal('hms-generate-billing-modal');
          
          let alertMsg = `Invoice generated successfully! Total amount: $${data.total_amount}. Status: ${data.status}.`;
          if (data.status === 'paid') {
            alertMsg += ' [Printable Payment Receipt Generated]';
          }
          
          const processAnother = confirm(`${alertMsg}\n\nProcess another bill?`);
          if (processAnother) {
            window.location.reload();
          } else {
            triggerContinueSessionPrompt('Billing transaction logged.');
          }
        }
      } catch (err) {
        showNotification(billingForm, 'danger', 'Server connection failed.');
      }
    });
  }

  // Record Diagnostic/Prescription Form (Doctor)
  const addRecordForm = document.getElementById('hms-add-record-form');
  if (addRecordForm) {
    addRecordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const patient_id = addRecordForm.recPatientId.value;
      const appointment_id = addRecordForm.recAppointmentId.value;
      const diagnosis = addRecordForm.recDiagnosis.value;
      const prescription = addRecordForm.recPrescription.value;
      const notes = addRecordForm.recNotes.value;

      try {
        const res = await fetch('/api/records', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ patient_id, appointment_id, diagnosis, prescription, notes })
        });
        const data = await res.json();
        if (!res.ok) {
          showNotification(addRecordForm, 'danger', data.error || 'Failed to save record.');
        } else {
          closeModal('hms-add-record-modal');
          triggerContinueSessionPrompt('Medical record logged. Electronic prescription routed to Pharmacist. Appointment Completed.');
        }
      } catch (err) {
        showNotification(addRecordForm, 'danger', 'Server connection failed.');
      }
    });
  }
}

/* ==========================================
   Live UI Interactions
   ========================================== */

// Staff Activation Toggle
async function toggleStaffStatus(staffId, currentStatus) {
  const newStatus = !currentStatus;
  try {
    const res = await fetch(`/api/staff/${staffId}/status`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: newStatus })
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || 'Failed to update status.');
    } else {
      triggerContinueSessionPrompt('Staff account status toggled.');
    }
  } catch (err) {
    alert('Server communication error.');
  }
}

// Reschedule Appointment Trigger
async function triggerReschedule(appId, doctorId, dateStr) {
  try {
    const res = await fetch(`/api/appointments/${appId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctor_id: doctorId, scheduled_at: dateStr })
    });
    const data = await res.json();
    if (res.status === 409 && data.suggestions) {
      let msg = `${data.error}\n\nSuggested alternative slots:\n`;
      data.suggestions.forEach((s, idx) => {
        msg += `${idx + 1}. ${new Date(s).toLocaleString()}\n`;
      });
      alert(msg);
    } else if (!res.ok) {
      alert(data.error || 'Failed to reschedule.');
    } else {
      closeModal('hms-reschedule-modal');
      triggerContinueSessionPrompt(`Successfully rescheduled. Queue index is now #${data.queue_position}`);
    }
  } catch (err) {
    alert('Server connection error.');
  }
}

// Cancel Appointment Trigger
async function cancelAppointment(appId) {
  if (!confirm('Are you sure you want to cancel this appointment?')) return;
  try {
    const res = await fetch(`/api/appointments/${appId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'Cancelled' })
    });
    if (res.ok) {
      triggerContinueSessionPrompt('Appointment cancelled.');
    } else {
      const data = await res.json();
      alert(data.error || 'Failed to cancel appointment.');
    }
  } catch (err) {
    alert('Server connection error.');
  }
}

// Invoice Payment Update (Pay outstanding)
async function recordPayment(billingId) {
  if (!confirm('Confirm receipt of payment and clear invoice?')) return;
  try {
    const res = await fetch(`/api/billing/${billingId}/pay`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' }
    });
    if (res.ok) {
      triggerContinueSessionPrompt('Payment recorded. Printable receipt generated.');
    } else {
      const data = await res.json();
      alert(data.error || 'Failed to record payment.');
    }
  } catch (err) {
    alert('Server connection error.');
  }
}

// View Patient Profile
async function viewPatientDetails(patientId) {
  try {
    const res = await fetch(`/api/patients/${patientId}`);
    if (!res.ok) {
      alert('Failed to load patient records.');
      return;
    }
    const data = await res.json();
    
    document.getElementById('detail-pat-name').textContent = data.patient.name;
    document.getElementById('detail-pat-gender').textContent = data.patient.gender;
    document.getElementById('detail-pat-dob').textContent = new Date(data.patient.dob).toLocaleDateString();
    document.getElementById('detail-pat-contact').textContent = data.patient.contact_info;
    document.getElementById('detail-pat-address').textContent = data.patient.address;

    const medHistory = document.getElementById('detail-med-history');
    medHistory.innerHTML = '';
    if (data.medical_records.length === 0) {
      medHistory.innerHTML = '<p style="color:var(--hms-color-text-muted);font-size:0.85rem;">No medical records on file.</p>';
    } else {
      data.medical_records.forEach(mr => {
        const item = document.createElement('div');
        item.style.borderBottom = '1px solid var(--hms-color-border)';
        item.style.padding = '8px 0';
        item.innerHTML = `
          <div style="display:flex;justify-content:between;font-weight:600;font-size:0.85rem;">
            <span>Dr. ${mr.doctor_name}</span>
            <span style="color:var(--hms-color-text-muted);margin-left:auto;">${new Date(mr.created_at).toLocaleDateString()}</span>
          </div>
          <div style="font-size:0.85rem;margin-top:4px;"><strong>Diagnosis:</strong> ${mr.diagnosis}</div>
          <div style="font-size:0.85rem;"><strong>Rx:</strong> ${mr.prescription}</div>
          <div style="font-size:0.85rem;"><strong>Dispense Status:</strong> <span class="hms-badge">${mr.dispense_status}</span></div>
          ${mr.notes ? `<div style="font-size:0.8rem;color:var(--hms-color-text-muted);margin-top:2px;">Notes: ${mr.notes}</div>` : ''}
        `;
        medHistory.appendChild(item);
      });
    }

    const billList = document.getElementById('detail-billing-list');
    billList.innerHTML = '';
    if (data.billing.length === 0) {
      billList.innerHTML = '<p style="color:var(--hms-color-text-muted);font-size:0.85rem;">No invoicing records on file.</p>';
    } else {
      data.billing.forEach(bill => {
        const item = document.createElement('div');
        item.style.display = 'flex';
        item.style.justifyContent = 'space-between';
        item.style.alignItems = 'center';
        item.style.padding = '8px 0';
        item.style.borderBottom = '1px solid var(--hms-color-border)';
        item.innerHTML = `
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Inv #${bill.id} - $${bill.total_amount}</div>
            <div style="font-size:0.75rem;color:var(--hms-color-text-muted);">Created: ${new Date(bill.created_at).toLocaleDateString()}</div>
          </div>
          <span class="hms-badge hms-${bill.status.toLowerCase()}">${bill.status}</span>
        `;
        billList.appendChild(item);
      });
    }

    openModal('hms-patient-details-modal');
  } catch (err) {
    console.error('Error fetching patient records:', err);
    alert('Server communication error.');
  }
}

// Trigger Medical Record entry for patient
function openRecordForm(patientId, appointmentId, patientName) {
  const form = document.getElementById('hms-add-record-form');
  if (form) {
    form.recPatientId.value = patientId;
    form.recAppointmentId.value = appointmentId || '';
    document.getElementById('rec-patient-name-display').textContent = patientName;
    openModal('hms-add-record-modal');
  }
}

// Trigger Invoice Generation for patient
function openBillingForm(patientId, appointmentId, patientName) {
  const form = document.getElementById('hms-generate-billing-form');
  if (form) {
    form.billPatientId.value = patientId;
    form.billAppointmentId.value = appointmentId;
    document.getElementById('bill-patient-name-display').textContent = patientName;
    
    // Clear itemized rows and reset display total
    document.getElementById('hms-itemized-services').innerHTML = '';
    document.getElementById('hms-invoice-total-display').textContent = '0.00';
    
    // Add default row (physician fee)
    const serviceListDiv = document.getElementById('hms-itemized-services');
    const row = document.createElement('div');
    row.className = 'hms-service-row';
    row.style.display = 'flex';
    row.style.gap = '8px';
    row.style.marginBottom = '8px';
    row.innerHTML = `
      <input type="text" class="hms-input service-desc" value="Physician Consultation" required style="flex:2;">
      <input type="number" step="0.01" class="hms-input service-cost" value="100.00" required style="flex:1;">
      <button type="button" class="hms-btn hms-btn-danger remove-service-btn" style="padding:10px;">X</button>
    `;
    serviceListDiv.appendChild(row);
    row.querySelector('.remove-service-btn').addEventListener('click', () => {
      row.remove();
      recalculateTotal();
    });
    row.querySelector('.service-cost').addEventListener('input', recalculateTotal);
    recalculateTotal();
    
    openModal('hms-generate-billing-modal');
  }
}

// Open Reschedule Modal Form
function openRescheduleForm(appId, doctorId, dateStr, docName) {
  document.getElementById('resched-app-id').value = appId;
  document.getElementById('resched-doc-id').value = doctorId;
  document.getElementById('resched-doctor-name-display').textContent = docName;
  
  const d = new Date(dateStr);
  const pad = (n) => String(n).padStart(2, '0');
  const formatted = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  
  document.getElementById('resched-time').value = formatted;
  openModal('hms-reschedule-modal');
}

// Handle Reschedule form submission
function submitReschedule() {
  const appId = document.getElementById('resched-app-id').value;
  const docId = document.getElementById('resched-doc-id').value;
  const timeVal = document.getElementById('resched-time').value;
  
  if (!timeVal) {
    alert('Please pick a date and time.');
    return;
  }
  
  triggerReschedule(appId, docId, timeVal);
}

/* ==========================================
   Live Filtering & Search
   ========================================== */
function initSearch() {
  const searchInput = document.getElementById('hms-patient-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      const query = searchInput.value.toLowerCase().trim();
      const rows = document.querySelectorAll('.hms-patient-search-row');
      
      rows.forEach(row => {
        const name = row.getAttribute('data-name').toLowerCase();
        const contact = row.getAttribute('data-contact').toLowerCase();
        const uniqueId = row.getAttribute('data-id').toLowerCase();
        
        if (name.includes(query) || contact.includes(query) || uniqueId.includes(query)) {
          row.style.display = '';
        } else {
          row.style.display = 'none';
        }
      });
    });
  }
}
