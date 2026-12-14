"""Shared calendar/preparation/reminder stepping, anchored to the original day."""
import re
from calendar import monthrange
from datetime import date,timedelta

def year_step(rule):
    if rule=='yearly':return 1
    match=re.fullmatch(r'years:([1-9]|[1-4][0-9]|50)',str(rule))
    return int(match[1]) if match else None

def next_date(current,rule,anchor_day):
    try:
        if rule=='daily':return current+timedelta(days=1)
        if rule=='weekly':return current+timedelta(days=7)
        if rule=='monthly':
            year=current.year+(current.month==12);month=current.month%12+1
        elif year_step(rule):year=current.year+year_step(rule);month=current.month
        else:return None
        return date(year,month,min(anchor_day,monthrange(year,month)[1]))
    except (ValueError,OverflowError):return None

def is_instance(base,day,rule):
    if day<base:return False
    step=year_step(rule)
    return bool(step and (day.year-base.year)%step==0 and day.month==base.month and day.day==min(base.day,monthrange(day.year,day.month)[1]))

def supported(rule):
    return rule in ('none','daily','weekly','monthly') or year_step(rule) is not None
