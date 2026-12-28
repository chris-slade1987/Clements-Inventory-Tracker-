import { test } from "node:test";
import assert from "node:assert/strict";
import { appointmentPdfTextToTsv, parseAppointmentSchedule } from "./routing-appointments-parse";

// Lines as `pdftotext -layout` prints the PestPac Appointment List.
const PDF = [
  "403 JASON Jason Borden         $50.00 641406         Janopoulos, Joanne & Joel           239-331-0083 Service Order        Yes",
  "01/01/27 Friday                 $0.00 120516         9803 Clear Lake Circle                                                RE-FILL BAIT",
  "                         00:15          11/16/26     Naples, FL 34109                        403                           BJAN1FRI",
  'Location Instructions: "Off vanderbilt beach rd by 75',
  "301 STEVE Steven Liberti       $85.00 643519             Laftas, Asmae                      407-561-5604 Service Order         Yes",
  "01/19/27 Tuesday                $0.00 128831             8719 The Esplanade Unit 7                                             PC-EOM",
  "10:27A-10:32A            00:05        11/24/26           Orlando, FL 32836-8785                            301                 BJAN3TUE",
  "310 SARAH Sarah Hoyt          $114.00 643150          Olson, Jim                        407-699-0648 Production            Yes",
  "01/14/27 Thursday               $0.00 118304          125 Tuskawilla Rd.                                                   SEN-MONITOR",
  "Date:                12/28/26 03:49 PM                                                                                       Page:             10",
  "10-11:00 AM               00:30       09/10/26        Winter Springs, Fl                               310                 T-JAN2THU",
].join("\n");

test("Appointment List PDF text converts to the export layout", () => {
  const a = parseAppointmentSchedule(appointmentPdfTextToTsv(PDF));
  assert.equal(a.length, 3);
  assert.deepEqual(
    { route: a[0].route, date: a[0].date, time: a[0].time, account: a[0].account, customer: a[0].customer, service: a[0].service, address: a[0].address, city: a[0].city, zip: a[0].zip, amount: a[0].amount },
    { route: "403", date: "2027/01/01", time: null, account: "120516", customer: "Janopoulos, Joanne & Joel", service: "RE-FILL BAIT", address: "9803 Clear Lake Circle", city: "Naples", zip: "34109", amount: 50 },
  );
  assert.equal(a[1].time, "10:27 AM-10:32 AM");
  assert.equal(a[1].route, "301");
  assert.equal(a[2].time, "10-11:00 AM"); // free-text window kept as printed
  assert.equal(a[2].city, "Winter Springs");
  assert.equal(a[2].state, "Fl");
});
