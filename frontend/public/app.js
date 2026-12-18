const API = '/api';
let token = localStorage.getItem('servicehub_token');
let currentUser = null;
let categories = [];
let activeTicketId = null;

function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  return $.ajax({ url: API + path, method: options.method || 'GET', headers,
    data: options.body ? JSON.stringify(options.body) : undefined });
}
function message(selector, text, success = false) {
  $(selector).removeClass('hidden success').toggleClass('success', success).text(text);
}
function toast(text) { $('#toast').text(text).removeClass('hidden'); setTimeout(() => $('#toast').addClass('hidden'), 2800); }
function escapeHtml(value) { return $('<div>').text(value ?? '').html(); }
function setAuthenticated(user, newToken) {
  currentUser = user; token = newToken; localStorage.setItem('servicehub_token', token);
  $('#auth-view').addClass('hidden'); $('#app-view').removeClass('hidden'); $('#logout-btn').removeClass('hidden');
  $('#user-label').text(`${user.full_name} · ${user.role}`);
  $('#welcome-title').text(user.role === 'student' ? `Hello, ${user.full_name.split(' ')[0]}` : 'IT support workspace');
  loadWorkspace();
}
function logout() {
  token = null; currentUser = null; localStorage.removeItem('servicehub_token');
  $('#app-view,#logout-btn').addClass('hidden'); $('#auth-view').removeClass('hidden'); $('#user-label').text('');
}
function switchTab(tab) {
  $('.tab').removeClass('active'); $(`.tab[data-tab="${tab}"]`).addClass('active');
  $('#login-form').toggleClass('hidden', tab !== 'login'); $('#register-form').toggleClass('hidden', tab !== 'register');
  $('#auth-message').addClass('hidden');
}
function loadWorkspace() {
  loadCategories(); loadTickets();
  if (['agent','admin'].includes(currentUser.role)) {
    $('#metrics').removeClass('hidden');
    api('/dashboard').done(({metrics:m}) => {
      const labels = [['Total',m.total],['Open',m.open],['In progress',m.in_progress],['Waiting',m.waiting],['Urgent',m.urgent]];
      $('#metrics').html(labels.map(([label,value]) => `<div class="metric"><span>${label}</span><strong>${value}</strong></div>`).join(''));
    });
  } else $('#metrics').addClass('hidden');
}
function loadCategories() {
  api('/categories').done(({categories:rows}) => {
    categories = rows;
    $('#category-select').html('<option value="">Select a category</option>' + rows.map(c => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join(''));
  });
}
function loadTickets() {
  const status = $('#status-filter').val();
  api('/tickets' + (status ? `?status=${encodeURIComponent(status)}` : '')).done(({tickets}) => {
    if (!tickets.length) { $('#ticket-list').html('<div class="empty">No requests found. Create a ticket when you need help.</div>'); return; }
    $('#ticket-list').html(tickets.map(t => `<article class="ticket" data-id="${t.id}">
      <div><div class="ticket-number">${escapeHtml(t.ticket_number)} · ${escapeHtml(t.category || 'Uncategorized')}</div>
      <h3>${escapeHtml(t.subject)}</h3><div class="ticket-meta"><span>Priority: ${escapeHtml(t.priority)}</span><span>${escapeHtml(t.requester_name || 'You')}</span><span>${new Date(t.updated_at).toLocaleString()}</span></div></div>
      <span class="pill ${t.status}">${t.status.replace('_',' ')}</span></article>`).join(''));
  }).fail(showApiError);
}
function showApiError(xhr) { toast(xhr.responseJSON?.error || 'Something went wrong. Please try again.'); }
function openNewTicket() { $('#ticket-message').addClass('hidden'); $('#ticket-form')[0].reset(); $('#ticket-modal').removeClass('hidden'); }
function renderTicketDetail(data) {
  const t = data.ticket;
  $('#detail-title').text(t.ticket_number);
  let actions = '';
  if (['agent','admin'].includes(currentUser.role)) {
    actions = `<div class="detail-actions">
      <label>Status<select id="edit-status">${['open','in_progress','waiting','resolved','closed'].map(s=>`<option value="${s}" ${s===t.status?'selected':''}>${s.replace('_',' ')}</option>`).join('')}</select></label>
      <label>Priority<select id="edit-priority">${['low','medium','high','urgent'].map(s=>`<option value="${s}" ${s===t.priority?'selected':''}>${s}</option>`).join('')}</select></label>
      <button id="save-ticket" class="btn btn-primary">Save changes</button></div>`;
  }
  $('#detail-content').html(`<div class="ticket-meta"><span>${escapeHtml(t.category || 'Uncategorized')}</span><span>Priority: ${escapeHtml(t.priority)}</span><span>Status: ${escapeHtml(t.status.replace('_',' '))}</span></div>
    <h3 style="margin-top:18px">${escapeHtml(t.subject)}</h3><p class="muted">Submitted by ${escapeHtml(t.requester_name)} · ${new Date(t.created_at).toLocaleString()}</p>
    <div class="detail-description">${escapeHtml(t.description)}</div><p class="ticket-meta" style="margin-top:12px">Location: ${escapeHtml(t.location || 'Not specified')} · Assigned to: ${escapeHtml(t.assignee_name || 'Unassigned')}</p>
    ${actions}<h3 style="margin-top:22px">Conversation</h3><div id="comments">${data.comments.map(c=>`<div class="comment"><b>${escapeHtml(c.author_name)}</b><small>${new Date(c.created_at).toLocaleString()}</small><p>${escapeHtml(c.body)}</p></div>`).join('') || '<p class="muted">No comments yet.</p>'}</div>
    <form id="comment-form" style="margin-top:15px"><label>Add a comment<textarea name="body" rows="3" maxlength="5000" required placeholder="Write a reply or provide more information…"></textarea></label><button class="btn btn-outline">Post comment</button></form>`);
  $('#detail-modal').removeClass('hidden');
}
$(function() {
  $('.tab').on('click', function(){ switchTab($(this).data('tab')); });
  $('#login-form').on('submit', function(e) {
    e.preventDefault(); const data = Object.fromEntries(new FormData(this).entries());
    api('/auth/login',{method:'POST',body:data}).done(r=>setAuthenticated(r.user,r.token)).fail(xhr=>message('#auth-message',xhr.responseJSON?.error || 'Sign in failed.'));
  });
  $('#register-form').on('submit', function(e) {
    e.preventDefault(); const data = Object.fromEntries(new FormData(this).entries());
    api('/auth/register',{method:'POST',body:data}).done(r=>{setAuthenticated(r.user,r.token);toast('Your account is ready.');}).fail(xhr=>message('#auth-message',xhr.responseJSON?.error || 'Registration failed.'));
  });
  $('#logout-btn').on('click',logout);
  $('#new-ticket-btn,#side-new-ticket').on('click',openNewTicket);
  $('#status-filter').on('change',loadTickets);
  $('#ticket-form').on('submit',function(e){
    e.preventDefault(); const raw=Object.fromEntries(new FormData(this).entries());
    const body={...raw,categoryId:raw.categoryId || null};
    api('/tickets',{method:'POST',body}).done(({ticket})=>{$('#ticket-modal').addClass('hidden');toast(`Request ${ticket.ticket_number} submitted.`);loadTickets();}).fail(xhr=>message('#ticket-message',xhr.responseJSON?.error || 'Could not submit request.'));
  });
  $('.close-modal').on('click',function(){$(this).closest('.modal').addClass('hidden');});
  $('.modal').on('click',function(e){if(e.target===this)$(this).addClass('hidden');});
  $('#ticket-list').on('click','.ticket',function(){
    activeTicketId=$(this).data('id'); api(`/tickets/${activeTicketId}`).done(renderTicketDetail).fail(showApiError);
  });
  $('#detail-content').on('submit','#comment-form',function(e){
    e.preventDefault();const body=$(this).find('[name=body]').val();
    api(`/tickets/${activeTicketId}/comments`,{method:'POST',body:{body}}).done(()=>api(`/tickets/${activeTicketId}`).done(renderTicketDetail)).fail(showApiError);
  });
  $('#detail-content').on('click','#save-ticket',function(){
    const body={status:$('#edit-status').val(),priority:$('#edit-priority').val()};
    api(`/tickets/${activeTicketId}`,{method:'PATCH',body}).done(()=>{toast('Ticket updated.');api(`/tickets/${activeTicketId}`).done(renderTicketDetail);loadTickets();}).fail(showApiError);
  });
  if (token) api('/auth/me').done(({user})=>setAuthenticated(user,token)).fail(logout);
});
