type TextControl=HTMLInputElement|HTMLTextAreaElement
type Edit={start?:number,end?:number,bubbles?:boolean}

// A plain .value assignment is silent. A range edit and a local input event
// let the SDK update its clear droplet without notifying the enclosing form.
// Only edits that already notified the form opt into bubbling.
export function setFieldText(input:TextControl,text:string,{start=0,end=input.value.length,bubbles=false}:Edit={}){
 input.setRangeText(text,start,end,'end')
 input.dispatchEvent(new Event('input',{bubbles}))
}
