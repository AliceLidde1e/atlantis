import test from 'node:test';
import assert from 'node:assert/strict';
import {validSchedule,dateLabel} from './site/schedule.mjs';

test('public schedule accepts counts but rejects malformed and private data',()=>{
 const good={schemaVersion:1,month:'2027-01',survey:{status:'open',url:'https://docs.google.com/forms/example'},events:[{date:'2027-01-23',type:'tournament',status:'confirmed',attendance:{confirmed:8,tentative:2}}]};
 assert.equal(validSchedule(good,'2027-01'),true);
 assert.equal(validSchedule({...good,month:'2027-02'},'2027-01'),false);
 assert.equal(validSchedule({...good,events:[{...good.events[0],attendance:{confirmed:-1,tentative:0}}]},'2027-01'),false);
 assert.equal(validSchedule({...good,events:[{...good.events[0],email:'private@example.com'}]},'2027-01'),false);
});
test('public dates show Japanese weekdays',()=>{
 assert.equal(dateLabel('2027-01-02'),'1月2日（土）');
 assert.equal(dateLabel('2027-01-08'),'1月8日（金）');
});

