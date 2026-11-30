function startRelativeAdd(relType) {
    const target = currentPeopleMap[contextTargetPersonId];
    if (!target) return;
    cancelEdit();
    pendingRelation = { type: relType, targetId: contextTargetPersonId };

    const sel = document.getElementById('existingPersonSelect');
    sel.innerHTML = '<option value="">-- בחרי אדם קיים מהאילן --</option>';
    Object.values(currentPeopleMap).forEach(p => {
        if (p.person_id !== contextTargetPersonId) {
            sel.innerHTML += '<option value="' + p.person_id + '">' + formatFullName(p) + '</option>';
        }
    });
    document.getElementById('existingPersonBox').style.display = 'block';

    if (['father', 'brother', 'son'].includes(relType)) {
        document.getElementById('gender').value = 'male';
    } else if (['mother', 'sister', 'daughter'].includes(relType)) {
        document.getElementById('gender').value = 'female';
    } else if (relType === 'child') {
        document.getElementById('gender').value = 'unknown';
    } else {
        document.getElementById('gender').value = target.gender === 'male' ? 'female' : 'male';
    }

    if (target.last_name && !['mother', 'spouse_married', 'spouse_divorced'].includes(relType)) {
        document.getElementById('lastName').value = target.last_name;
    }

    const labels = {
        spouse_married: '💍 הוספת/חיבור בן/בת זוג',
        spouse_divorced: '💔 הוספת/חבר גרוש/ה',
        father: '👨 הוספת/חבר אבא',
        mother: '👩 הוספת/חבר אמא',
        brother: '👦 הוספת/חבר אח',
        sister: '👧 הוספת/חבר אחות',
        son: '👶 הוספת/חבר בן',
        daughter: '👧 הוספת/חבר בת',
        child: '👶 הוספת צאצא (מין לא ידוע)'
    };
    document.getElementById('formTitle').textContent = labels[relType] + ' עבור: ' + formatFullName(target);
    document.getElementById('btnAddPerson').textContent = '💾 שמור אדם חדש וחבר';
    document.getElementById('btnAddPerson').style.background = '#059669';
    document.getElementById('btnCancelEdit').style.display = 'inline-block';
    document.getElementById('personFormBox').scrollIntoView({ behavior: 'smooth' });
}
